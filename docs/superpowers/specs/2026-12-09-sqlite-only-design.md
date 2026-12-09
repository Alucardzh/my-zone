# 只用 SQLite：清理 PostgreSQL — 设计（简短）

- 日期：2026-12-09
- 状态：按用户指示执行。原话：「放弃postgresql方案，只用sqlite。docker里也把postgresql清理掉。」
- 范围：后端数据库配置、Docker Compose、环境变量模板、README

## 意图

项目不再支持 PostgreSQL，只支持 SQLite。好处是部署不需要数据库服务，本地和 Docker 的行为一致，后面「热度」这类表结构变更也只需要照顾一种库。

## 目标、非目标、反目标

### 目标

1. 后端不依赖任何数据库服务就能启动，默认且唯一使用 SQLite。
2. Docker Compose 里不再有 PostgreSQL 服务、profile 和覆盖文件。
3. README、环境变量模板与实际行为一致。

### 非目标

- **不改环境变量名 `POSTGRES_SQLITE_DB_PATH`。** 现有的 `.env`（不在 git 里）和 `Dockerfile` 都依赖这个名字，改名会让已部署的环境连不上库。名字里的 `postgres_` 前缀是个历史包袱，保留并加注释说明。
- **不动 `backend/pyproject.toml` 和 `backend/uv.lock`。** `tortoise-orm[asyncpg]` 留在依赖里但不再使用；重新生成锁文件有破坏 Docker 构建（`uv sync --locked`）的风险。
- 不改 SearXNG 自带配置里它自己的 postgresql 示例（`depends/searxng/settings.yml`）。
- 不改用户本地的 `.env`。
- 升级过程本身不迁移数据：应用启动时不会去读旧的 PostgreSQL。要把旧库里的数据搬过来，用「导出收藏 / 导入收藏」，或者 2026-12-09 追加的迁移脚本（见决定 7）。

### 反目标

- 已部署的环境升级后连不上库，或者数据「消失」。

## 约束（代码事实）

- `Dockerfile` 里 `COPY .env /root/.env`，后端的 `ENV_FILE` 就是 `/root/.env`。
- Compose 把宿主机的 `./backend` 挂载到容器的 `/app`，所以容器里的 SQLite 文件实际落在宿主机的 `backend/db_data/`，数据本来就持久化在宿主机上。
- 后端启动时会对 SQLite 做一次热备份（`safe_backup`），目前挂在一个「数据库类型是 sqlite」的判断下面。
- 用户本机的 `.env` 已经是 `POSTGRES_DB_TYPE=sqlite`；本机没有本项目的 PostgreSQL 数据目录，也没有在跑本项目的容器。

## 决定

1. **后端一律使用 SQLite**，不再读 `POSTGRES_DB_TYPE`。旧 `.env` 里即使还写着 `postgres`，也不会再去连 PostgreSQL。
2. `DatabaseSettings` 只保留 SQLite 路径一个配置项和 `db_config`；PostgreSQL 的连接配置、`db_type`、`external` 一并删除。
3. `main.py` 里启动前的热备份改为无条件执行。
4. 删除 `docker-compose.postgres.yml`；`docker-compose.yml` 删掉 `db` 服务和 `api` 上的 `POSTGRES_HOST=db`；`.dockerignore`、`.gitignore` 删掉 `depends/pgdata/`。
5. `env.template` 删掉数据库类型开关和 PostgreSQL 配置段，更新启动方式示例。
6. README 里所有 PostgreSQL 的内容改为只支持 SQLite，并在「更新日志」里写明：**之前用 PostgreSQL 的部署，升级前先用「导出收藏」导出数据，再在 SQLite 环境里「导入收藏」**。旧数据不会被删除，只是不再被读取。
7. **（2026-12-09 追加）提供迁移脚本** `backend/scripts/migrate_from_postgres.py`，把旧 PostgreSQL 里的 `users`、`categories`、`websites` 并入 SQLite（`refresh_tokens` 不迁移，迁移后重新登录）。
   - 与「导出收藏 / 导入收藏」的分工：导入收藏不带账号、图标会重新下载，要求旧部署还能跑；脚本带账号与密码、保留顺序与时间，只要能连到旧库（或它的备份恢复出来的库）就行。
   - 是「并入」而不是「覆盖」：同名账号、同名分类、同一用户下同 URL 的网站，以 SQLite 里已有的为准；其余插入，并保留原 id（被占用时重新分配）和外键关系。
   - 默认只演练，加 `--apply` 才写；写之前自动给 SQLite 做一份备份；目标库表结构不是最新时拒绝执行并提示先启动一次后端。

## 验证

- 后端：不带数据库类型、甚至把类型写成 `postgres`，都能在一份新的 SQLite 文件上启动并登录；启动时的热备份照常生成。
- Docker：`docker compose config` 通过且只有 `api`、`searxng` 两个服务；用独立的 SQLite 文件和独立的镜像标签做一次构建、启动、登录、建分类、重启、确认数据还在的冒烟测试，全程不碰本机真实的数据库文件和正式镜像标签。
- `README.md`、`env.template`、`docker-compose.yml` 里不再出现 PostgreSQL（更新日志里的迁移说明除外）。
