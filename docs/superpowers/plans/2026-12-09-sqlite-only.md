# 只用 SQLite：清理 PostgreSQL 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让项目只支持 SQLite——后端不再有 PostgreSQL 的配置分支，Docker Compose 不再有 PostgreSQL 服务，文档与环境变量模板同步。

**Architecture:** 改动集中在后端配置类、Compose 文件和文档；数据库连接、模型、接口都不动。验证方式是真实启动后端，以及用独立的数据库文件和镜像标签做一次 Docker 冒烟测试。

**Tech Stack:** FastAPI + Tortoise ORM（SQLite 引擎）；Docker Compose。

**Spec:** `docs/superpowers/specs/2026-12-09-sqlite-only-design.md`

**前置条件：** 已在 `feat/star-map` 分支上完成 `2026-12-08-star-map-stage-1.md` 的 Task 0（基线提交）。本计划执行完再回到那份计划的 Task 1。

## Global Constraints

- 不改 `backend/pyproject.toml`、`backend/uv.lock`；`tortoise-orm[asyncpg]` 留在依赖里。
- 不改环境变量名 `POSTGRES_SQLITE_DB_PATH`，也不改 `DatabaseSettings` 的 `env_prefix`。
- 不改用户本地的 `.env`（它不在 git 里），不改 `depends/searxng/settings.yml`。
- 冒烟测试不得读写本机真实的 `backend/db_data/my_navi.sqlite3`，不得覆盖镜像标签 `docker.sihanfu.cn:15999/mynavi-api:latest`。
- 不碰本机上别的项目的容器（`dev-postgres`、`dev-redis`、`pgadmin`）。
- 代码注释和提交信息用中文。

## Review Focus

1. 旧的 `.env` 里还写着 `POSTGRES_DB_TYPE=postgres`、`POSTGRES_HOST=db`、`POSTGRES_PASSWORD=…` —— 后端必须照样用 SQLite 启动，不报错 —— Task S0 的启动检查（故意把类型写成 `postgres`）。
2. 升级后第一次 `docker compose up -d`（不带任何 profile）—— 必须能直接起来，不再因为缺少 `db` 服务而失败 —— Task S1 的 `docker compose config` 与冒烟测试。
3. 容器重启后数据还在 —— SQLite 文件要落在宿主机上而不是容器里 —— Task S1 的重启检查与 `ls backend/db_data/`。
4. `docker compose` 运行前 `frontend/dist` 不存在 —— Docker 会以 root 身份创建这个目录，之后普通用户无法再构建前端 —— Task S1 冒烟测试的第一步（先 `npm run build`）。
5. 删掉 `docker-compose.postgres.yml` 后仍有文档或脚本引用它 —— Task S1 的全局搜索。

---

### Task S0: 后端只用 SQLite

**Files:**
- Modify: `backend/app/config.py`（`DatabaseSettings`）、`backend/app/main.py`（`lifespan`）

**Interfaces:**
- Produces: `DatabaseSettings` 只保留 `sqlite_db_path: str = "./db_data/my_navi.sqlite3"` 一个字段和 `db_config` 属性（返回原来的 `sqlite_config` 内容，键名不变：`connections.default.engine = "tortoise.backends.sqlite"`、`credentials.file_path`）。`db_type`、`external`、`host`、`port`、`user`、`password`、`database`、`config`、`sqlite_config` 全部删除。
- `db_settings.db_config` 的调用方（`main.py` 的 `init_db(config=db_settings.db_config)`、`tasks/db_backup.py` 的 `db_settings.sqlite_db_path`）不需要改。

- [ ] **Step 1: 改 `config.py`** — 按上面的接口精简 `DatabaseSettings`；在 `env_prefix = "postgres_"` 上方加一行注释，说明这是为了兼容现有 `.env` 里 `POSTGRES_SQLITE_DB_PATH` 的名字而保留的。
- [ ] **Step 2: 改 `main.py`** — `lifespan` 里去掉 `if db_settings.db_type == "sqlite"` 的判断和对应的注释，热备份无条件执行。
- [ ] **Step 3: 启动检查**

```bash
cd backend && uv sync --locked          # 创建 backend/.venv，已被 gitignore；--locked 不会改 uv.lock
rm -f db_data/sqlite_only_smoke.sqlite3*
export POSTGRES_SQLITE_DB_PATH=./db_data/sqlite_only_smoke.sqlite3 POSTGRES_DB_TYPE=postgres \
       SUPERADMIN_NAME=starmap_test SUPERADMIN_PASSWORD=starmap_test_pw JWT_SECRET_KEY=starmap_test_secret \
       RATE_LIMIT_DEFAULT_LIMIT=2000 RATE_LIMIT_LOGIN_LIMIT=100
BEFORE=$(ls db_data/backup 2>/dev/null | wc -l)
uv run python -c "from app.config import db_settings; print(db_settings.db_config['connections']['default']['engine'], db_settings.sqlite_db_path)"
```

预期输出：`tortoise.backends.sqlite ./db_data/sqlite_only_smoke.sqlite3`（环境变量里的类型写的是 `postgres`，但已不起作用）。

```bash
uv run python -m app.main               # 后台运行，监听 8000
curl -s http://127.0.0.1:8000/health    # {"status":"ok"}
TOKEN=$(curl -s -X POST http://127.0.0.1:8000/api/auth/login -H 'Content-Type: application/json' -d '{"username":"starmap_test","password":"starmap_test_pw"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["access_token"])')
curl -s http://127.0.0.1:8000/api/websites/ -H "Authorization: Bearer $TOKEN"      # []
ls db_data/backup | wc -l               # 比 $BEFORE 多：启动时的热备份照常执行
```

- [ ] **Step 4: 残留检查** — 停掉后端。`grep -rn -i -E 'postgres|asyncpg' backend/app` 预期只剩 `config.py` 里关于环境变量前缀的注释。
- [ ] **Step 5: 清理与提交** — 删除 `db_data/sqlite_only_smoke.sqlite3*`，以及本次新增的 `db_data/backup/backup_*.sqlite3`。

```bash
git add backend/app/config.py backend/app/main.py
git commit -m "后端只支持 SQLite，移除 PostgreSQL 配置分支"
```

---

### Task S1: Docker 与文档清理

**Files:**
- Modify: `docker-compose.yml`、`.dockerignore`、`.gitignore`、`env.template`、`README.md`
- Delete: `docker-compose.postgres.yml`

**Interfaces:**
- `docker-compose.yml` 只剩 `api`、`searxng` 两个服务；`api` 不再有 `POSTGRES_HOST=db`，其余不变。`searxng` 的 profile 不动。
- README 的「更新日志」新增一条，包含这句迁移说明：**之前用 PostgreSQL 的部署，升级前先用「导出收藏」导出数据，再在 SQLite 环境里「导入收藏」；旧数据不会被删除，只是不再被读取。**

- [ ] **Step 1: 改 `docker-compose.yml`** — 删除整个 `db` 服务；删除 `api` 的 `environment: - POSTGRES_HOST=db` 和它上面两行关于 db 依赖的注释。
- [ ] **Step 2: 删除 `docker-compose.postgres.yml`**（`git rm`）；`.dockerignore` 和 `.gitignore` 各删掉 `depends/pgdata/` 这一行。
- [ ] **Step 3: 改 `env.template`**
  - 删除「数据库类型选择」那三行注释和 `# POSTGRES_DB_TYPE=sqlite`。
  - 「Docker Compose 启动方式示例」只保留两条：带 SearXNG 的 `docker-compose --profile searxng up -d` 和不带的 `docker-compose up -d`。
  - 删除「PostgreSQL 数据库配置」整段（从它的标题注释到 `POSTGRES_PASSWORD`）。SQLite 那段的说明改成「SQLite 数据库文件路径（容器内路径；对应宿主机的 `backend/db_data/`）」。
- [ ] **Step 4: 改 `README.md`** — 把所有「支持 PostgreSQL」「PostgreSQL 16 / SQLite 二选一」之类的表述改成只支持 SQLite；删掉 PostgreSQL 的部署命令、环境变量说明、「数据库选择」里的 PostgreSQL 小节、项目结构里的 `pgdata/`、服务说明里的 `db`；数据库相关的内容统一成 SQLite。在「更新日志」加一条，带上接口部分要求的那句迁移说明。
- [ ] **Step 5: 残留检查**

```bash
grep -n -i postgres README.md env.template docker-compose.yml .dockerignore .gitignore
git grep -n 'docker-compose.postgres' || echo '没有引用'
```

预期：`README.md` 只剩更新日志里的迁移说明那一处（可以再有一处说明「环境变量名里的 POSTGRES_ 前缀是为兼容保留的」）；`git grep` 没有引用。`depends/searxng/settings.yml` 里的示例不在检查范围内。

- [ ] **Step 6: Compose 配置检查**

```bash
docker compose config --quiet && echo OK
docker compose config --services
```

预期：`OK`；服务只有 `api` 和 `searxng`。

- [ ] **Step 7: Docker 冒烟测试**（用独立的镜像标签和数据库文件）
  - 先 `cd frontend && npm run build` 生成 `frontend/dist`（Review Focus 4）。
  - 写覆盖文件：

```bash
cat > /tmp/mynavi-smoke.override.yml <<'EOF'
services:
  api:
    image: mynavi-api:sqlite-smoke
    environment:
      - POSTGRES_SQLITE_DB_PATH=/app/db_data/docker_smoke.sqlite3
      - SUPERADMIN_NAME=starmap_test
      - SUPERADMIN_PASSWORD=starmap_test_pw
      - JWT_SECRET_KEY=starmap_test_secret
      - RATE_LIMIT_DEFAULT_LIMIT=2000
      - RATE_LIMIT_LOGIN_LIMIT=100
EOF
```

  - 构建并启动：

```bash
docker compose -f docker-compose.yml -f /tmp/mynavi-smoke.override.yml build api
docker compose -f docker-compose.yml -f /tmp/mynavi-smoke.override.yml up -d api
sleep 15
PORT=$(grep -E '^WEB_PORT=' .env | cut -d= -f2)        # 本机是 8380
curl -s http://127.0.0.1:$PORT/health                  # {"status":"ok"}
```

  容器的健康检查用的是 `wget`，镜像里未必有，所以不要等它变成 `healthy`，直接从宿主机访问。如果构建因为网络等原因失败，在汇报里写明「Docker 冒烟测试未完成」，不要跳过前面已经通过的步骤。
  - 登录、建一个分类，然后重启，确认数据还在：

```bash
BASE=http://127.0.0.1:$PORT/api
TOKEN=$(curl -s -X POST $BASE/auth/login -H 'Content-Type: application/json' -d '{"username":"starmap_test","password":"starmap_test_pw"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["access_token"])')
curl -s -X POST $BASE/categories/ -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"name":"SmokeTest"}'
docker compose -f docker-compose.yml -f /tmp/mynavi-smoke.override.yml restart api
sleep 15
curl -s $BASE/categories/ -H "Authorization: Bearer $TOKEN" | grep -o SmokeTest     # 有输出
ls -la backend/db_data/docker_smoke.sqlite3                                              # 文件在宿主机上
```

- [ ] **Step 8: 清理**

```bash
docker compose -f docker-compose.yml -f /tmp/mynavi-smoke.override.yml down
docker rmi mynavi-api:sqlite-smoke
rm -f backend/db_data/docker_smoke.sqlite3* /tmp/mynavi-smoke.override.yml
git status --short          # 预期只有本任务要提交的改动（frontend/dist、备份文件都已被忽略）
```

- [ ] **Step 9: Commit**

```bash
git add -A -- docker-compose.yml docker-compose.postgres.yml .dockerignore .gitignore env.template README.md
git commit -m "Docker 编排与文档清理 PostgreSQL，只保留 SQLite 部署"
```
