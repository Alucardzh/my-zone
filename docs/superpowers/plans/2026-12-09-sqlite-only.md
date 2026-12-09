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
- Task S2 只允许创建并删除它自己起的一次性容器 `mynavi-migrate-test-pg`（只绑 `127.0.0.1:55432`）；迁移脚本和文档里不得出现真实密码；不读写用户真实的 `backend/db_data/my_navi.sqlite3*`；不启动后端服务（需要表结构时用 Tortoise 的离线脚本生成）。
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

---

### Task S2: PostgreSQL → SQLite 数据迁移脚本

用户 2026-12-09 追加：旧的 PostgreSQL 部署里还有数据，希望能直接迁进 SQLite。

**Files:**
- Create: `backend/scripts/migrate_from_postgres.py`
- Modify: `README.md`（「更新日志」里的迁移说明）

**Interfaces:**
- 用法：`cd backend && uv run python scripts/migrate_from_postgres.py [--pg-dsn DSN] [--sqlite PATH] [--icons-from DIR] [--verbose] [--apply]`。DSN 也可以由环境变量 `MYNAVI_PG_DSN` 提供（推荐：密码不出现在命令行参数里。但 `export …='…密码…'` 本身会进 shell 历史，所以说明里要用 `read -rs` 读入再导出）；两处都没有就报错退出。
- 默认只演练（dry-run）：连源库、算出将插入 / 跳过 / 映射的数量并打印，不写目标库。加 `--apply` 才写。
- Produces：把源库 `users`、`categories`、`websites` 三张表并入目标 SQLite；`refresh_tokens` 不迁移（迁移后重新登录）。
- 脚本不得 import `app.config`（它在导入时读 `/root/.env`，普通用户读不到）。目标库路径的优先级：`--sqlite` > 环境变量 `POSTGRES_SQLITE_DB_PATH` > `./db_data/my_navi.sqlite3`（与项目默认一致；脚本读的是进程环境，不读 `.env`）。时间按项目时区 `Asia/Shanghai` 处理（与 `db_config["timezone"]` 一致）。

- [ ] **Step 1: 读源库** — 用 `asyncpg`（已是依赖）按表名 `SELECT *`，只取已知列，缺的列取默认值（`heat` 为 0、`heat_at` 为 NULL）。时间列（PostgreSQL 里带时区）换成上海的不带时区时间，写法与项目一致（`YYYY-MM-DD HH:MM:SS.ffffff`）。
- [ ] **Step 2: 合并规则** — 全部在一个事务里，任何一步出错就回滚，目标库保持原样：
  - `users`：按 `username` 匹配。目标里已有同名用户 → 旧 id 映射到现有 id，保留目标里的账号与密码；没有 → 插入，原 id 空着就沿用，被占用就重新分配。
  - `categories`：按 `name` 匹配（应用里分类名全局唯一）。已有 → 映射；没有 → 插入，`created_user_id` 用映射后的用户 id，保留 `description`、`icon`、`sort_order`、`created_at`。
  - `websites`：按「同一用户 + 同一 URL」匹配（比较前去掉末尾的斜杠）。已有 → 跳过，保留目标里的版本；没有 → 插入，`category_id`、`owner_id` 用映射后的 id，其余字段原样带入。
  - 每张表插入完，把 `sqlite_sequence` 抬到当前最大 id，保证之后新建的记录不撞 id。
- [ ] **Step 3: 安全措施**
  - 目标库里缺 `users` / `categories` / `websites` 表，或 `websites` 缺 `heat`、`heat_at` 列 → 提示「先启动一次后端再迁移」并退出，不写任何东西。
  - `--apply` 时写之前先用 `sqlite3` 的 `Connection.backup()` 给目标库做一份在线备份：`db_data/backup/before_pg_migration_<时间>.sqlite3`（目录不存在就创建）。
  - 结束时打印汇总：各表插入 / 跳过 / 映射的数量、备份文件路径。`--verbose` 时逐条列出插入了什么、跳过了什么。
  - Ctrl-C 的语义要老实：只用 `asyncio.run` 包住「读源库」这一步，备份、事务、拷图标留在同步的流程里。否则第一次 Ctrl-C 只会给主任务打取消标记，同步段照常提交，最后却打印「已中断」——写入已经发生而退出状态说中断。
- [ ] **Step 4: `--icons-from DIR`（可选）** — 把这次插入的网站引用的图标文件从 `DIR` 拷到 `./icons/`，目标已存在的不覆盖；汇总里写明拷了几个、源目录里缺了几个。
- [ ] **Step 5: 验证** — 用一次性的 PostgreSQL 容器，不碰本机其它容器：
  - 起容器（镜像本机已有）：
    ```bash
    docker run -d --name mynavi-migrate-test-pg -e POSTGRES_USER=its_me -e POSTGRES_PASSWORD=migrate_test_pw -e POSTGRES_DB=my_navi -p 127.0.0.1:55432:5432 postgres:15-alpine
    ```
    DSN：`postgresql://its_me:migrate_test_pw@127.0.0.1:55432/my_navi`。
  - 在容器里建旧库的三张表并插入样例数据，至少覆盖：两个用户、三个分类（其中一个的 `created_user` 是第二个用户）、六个网站。其中各有一条与目标库「同用户名」「同分类名」「同 URL（末尾多一个斜杠）」的记录；另有一个用户的 id 与目标库里现有用户的 id 相同但用户名不同（测 id 冲突）；一条网站带 `icon` 文件名，并在一个临时目录里放好对应文件。旧库的列与旧模型一致（`websites` 没有 `heat`、`heat_at`）。
  - 目标库：用 `Tortoise.init` + `generate_schemas` 把当前模型建到 `db_data/migrate_test.sqlite3`。脚本放 /tmp，在 `backend/` 下用 `unshare -r -m sh -c 'mount -t tmpfs tmpfs /root && exec uv run python /tmp/<脚本>.py'` 跑（`app.config` 只能在里面导入），环境变量 `POSTGRES_SQLITE_DB_PATH=./db_data/migrate_test.sqlite3`。再手工插入一个用户、一个分类、一个网站作为「目标库已有数据」。
  - 检查项（每项给出真实输出；**完整的运行日志保存到 `.superpowers/sdd/2026-12-09-sqlite-only/task-S2-verify.log`，不要随清理删除**——审查者要能回看每一项的结论行）：
    1. dry-run 不改库：跑前跑后各表行数相同，打印的数量与预期一致。
    2. `--apply` 之后：新用户 / 新分类 / 新网站的数量正确；三条「已存在」的都被跳过，且 id 映射到了已有记录（新网站的 `category_id`、`owner_id` 指向已有记录的 id）；id 冲突的用户拿到了新的 id；`created_at` 是不带时区的上海时间；热度是 0 / NULL；备份文件已生成。
    3. 再跑一次 `--apply`：全部跳过，行数不变（幂等）。
    4. `--icons-from` 把文件拷进了 `./icons/`，再跑一次不会覆盖。
    5. 造一个缺热度列的目标库：脚本按 Step 3 退出，且不写任何东西。
  - 清理：`docker rm -f mynavi-migrate-test-pg`（只删这一个容器）；删除 `db_data/migrate_test.sqlite3*`、`db_data/backup/before_pg_migration_*.sqlite3`、本次拷进 `./icons/` 的测试图标、/tmp 下的脚本；`git status` 里不应出现 `backend/icons/`、`backend/db_data/`、`backend/logs/` 下的文件。
- [ ] **Step 6: 改 README** — 把「更新日志」里那条迁移说明扩成紧随其后的一小节，写清楚：
  - 两种迁移方式：应用自带的「导出收藏 / 导入收藏」（不带账号，图标会重新下载）；本脚本（带账号与密码，保留顺序与时间；默认演练、`--apply` 才写、写之前自动备份；同名账号、同名分类、同 URL 的网站以 SQLite 里已有的为准）。
  - 连到旧库的三种做法：① 服务器上临时给旧的 `db` 服务发布端口（旧编排里被注释掉的 `ports` 两行），再从本机开 SSH 隧道；② 在服务器上 `pg_dump` 导出，恢复到一个连得到的 PostgreSQL（比如本机的开发库）再迁移；③ 在服务器的 api 容器里执行脚本，DSN 写 `db:5432`。
  - 命令示例里的密码一律用占位符。
- [ ] **Step 7: Commit**

```bash
git add backend/scripts/migrate_from_postgres.py README.md
git commit -m "只用 SQLite：加入 PostgreSQL → SQLite 迁移脚本"
```
