# 麦粽-MyZone

> 我的地盘我做主 - 个人网站导航系统

一个现代化的个人网站导航系统，支持网站分类管理、图标自定义、搜索功能等特性。采用前后端分离架构，支持多种部署方式。

## 🚀 项目特性

- **现代化界面**：基于 Vue 3 + TypeScript + Tailwind CSS 构建的响应式界面
- **SQLite 存储**：使用 SQLite 数据库，无需额外数据库服务
- **Docker 部署**：完整的 Docker 容器化部署方案
- **搜索集成**：可选的 SearXNG 搜索引擎集成
- **图标管理**：支持自定义网站图标
- **分类管理**：灵活的网站分类系统
- **用户认证**：基于 JWT 的用户认证系统
- **低消耗**: Docker Sqlite方案部署，大小约260MB, 运行占用内存约72MB(飞牛OS环境)

## 🏗️ 技术架构

### 后端技术栈

- **框架**：FastAPI (Python 3.11+)
- **数据库**：SQLite 3
- **ORM**：Tortoise ORM
- **认证**：JWT (JSON Web Tokens)
- **异步支持**：asyncio + uvicorn
- **容器化**：Docker + Docker Compose

### 前端技术栈

- **框架**：Vue 3 + TypeScript
- **构建工具**：Vite
- **UI 框架**：Tailwind CSS
- **状态管理**：Pinia
- **路由**：Vue Router 4
- **拖拽功能**：SortableJS + VueDraggable

### 基础设施

- **Web 服务器**：Nginx
- **数据库**：SQLite 3
- **搜索引擎**：SearXNG (可选)
- **容器编排**：Docker Compose

## 📦 项目结构

```txt
MyNavi/
├── backend/                # 后端服务
│   ├── app/
│   │   ├── db/             # 数据库模型
│   │   ├── routers/        # API 路由
│   │   ├── tasks/          # 后台任务
│   │   └── main.py         # 应用入口
│   ├── icons/              # 图标资源
│   └── db_data/            # 数据库文件
├── frontend/               # 前端应用
│   ├── src/
│   │   ├── components/     # Vue 组件
│   │   ├── views/          # 页面视图
│   │   ├── stores/         # Pinia 状态管理
│   │   └── api/            # API 接口
│   └── dist/               # 构建输出
├── depends/                # 依赖服务配置
│   ├── nginx/              # Nginx 配置
│   └── searxng/            # SearXNG 配置
├── docker-compose.yml      # Docker 编排配置
├── DockerfileBackend       # 后端 Docker 镜像
├── DockerfileFrontend      # 前端 Docker 镜像
└── env.template            # 环境变量模板
```

## 🚀 快速开始

### 环境要求

- Docker & Docker Compose
- Node.js 18+ (本地开发)
- Python 3.11+ (本地开发)

### 1. 克隆项目

```bash
git clone <repository-url>
cd MyNavi
```

### 2. 配置环境变量

```bash
cp env.template .env
# 编辑 .env 文件，配置数据库和其他参数
```

### 3. 部署方式

#### 方式一：Docker Compose 部署（推荐）

**启动服务：**

```bash
docker-compose up -d
```

**启用搜索引擎功能：**

```bash
docker-compose --profile searxng up -d
```

#### 方式二：本地开发

**启动后端：**

```bash
cd backend
uv sync
uv run python -m app.main
```

**启动前端：**

```bash
cd frontend
npm install
npm run dev
```

### 4. 访问应用

- **主应用**：http://localhost:3000 # 本地开发；docker 部署的端口是 .env 里的 WEB_PORT（env.template 里是 8380，不设置时 compose 默认 80）
- **API 文档**：http://localhost:8000/docs
- **搜索引擎**：http://localhost:58080 (如果启用了 SearXNG；端口是 .env 里的 SEARXNG_BIND_PORT，env.template 里是 58080，不设置时 compose 默认 8080)

## ⚙️ 配置说明

### 环境变量配置

主要配置项：

```bash
# 数据库配置（SQLite）
POSTGRES_SQLITE_DB_PATH=/app/db_data/my_navi.sqlite3  # SQLite 数据库文件路径（容器内路径；对应宿主机的 backend/db_data/）
# 说明：环境变量名里的 POSTGRES_ 前缀是历史遗留（从 PostgreSQL 方案迁移时保留），
# 现在只剩这一个带前缀的变量；其余 PostgreSQL 环境变量已全部移除

# 应用配置
JWT_SECRET_KEY=your-secret-key     # JWT 密钥
DEBUG=false                         # 调试模式

# 管理员配置
SUPERADMIN_NAME=admin               # 管理员用户名
SUPERADMIN_PASSWORD=your-password   # 管理员密码

# 服务端口
WEB_PORT=8380                       # Web 服务端口（env.template 里的值；不设置时 compose 默认 80）
SEARXNG_BIND_PORT=58080             # 搜索引擎端口（env.template 里的值；不设置时 compose 默认 8080）
```

### 数据库

项目仅使用 SQLite 数据库：

- 无需额外配置
- 数据文件存储在 `backend/db_data/` 目录
- 适合个人使用足够

## 🔧 开发指南

### 后端开发

```bash
cd backend
# 安装依赖
uv lock && uv sync --active  # Linux
# uv lock; uv sync --active # Windows Powershell

# 数据库迁移
aerich init -t app.db.config.db_settings.config
aerich init-db

# 启动开发服务器
python -m app.main
```

### 前端开发

```bash
cd frontend
# 安装依赖
npm install

# 启动开发服务器
npm run dev

# 构建生产版本
npm run build
```

### API 接口

后端提供 RESTful API 接口：

- `GET /api/websites` - 获取网站列表
- `POST /api/websites` - 创建网站
- `PUT /api/websites/{id}` - 更新网站
- `DELETE /api/websites/{id}` - 删除网站
- `POST /api/websites/{id}/visit` - 上报一次访问，更新热度
- `GET /api/categories` - 获取分类列表
- `POST /api/auth/login` - 用户登录

## 📊 功能特性

### 网站管理

- ✅ 网站添加、编辑、删除
- ✅ 网站分类管理
- ✅ 自定义网站图标
- ✅ 网站排序（拖拽）
- ✅ 网站搜索

### 用户系统

- ✅ JWT 用户认证
- ✅ 管理员权限控制
- ✅ 会话管理

### 系统功能

- ✅ 响应式设计
- ✅ 暗色/亮色主题
- ✅ 数据备份
- ✅ 健康检查

## 🐳 Docker 部署

### 服务说明

- **api**：后端 API 服务。前端页面也由它提供——api 容器里已经带了 Nginx，编排文件里整段注释掉的 `web` 服务用不着
- **searxng**：搜索引擎（可选）

## 🔍 搜索引擎集成

项目支持集成 SearXNG 搜索引擎：

1. 启用 SearXNG 服务：

```bash
docker-compose --profile searxng up -d
```

2. 配置搜索参数：

```bash
SEARXNG_BASE_URL=http://localhost:58080/
SEARXNG_BIND_PORT=58080
```

3. Proxy：

Searxng如果需要开启Proxy，修改depengs/searxng/settings.yml第192-196行

```yml
proxies:
    http:
      - http://your_proxy_ip:proxy_port
    https:
      - http://your_proxy_ip:proxy_port
```

## 📝 更新日志

### 未发布
- ✅ 数据库仅支持 SQLite，移除 PostgreSQL 部署方式与独立的 PostgreSQL 编排文件
- ⚠️ 迁移说明：之前用 PostgreSQL 的部署，升级前先用「导出收藏」导出数据，再在 SQLite 环境里「导入收藏」；旧数据不会被删除，只是不再被读取。想把账号也一起搬过来，用下面的迁移脚本。

#### 从 PostgreSQL 迁移旧数据

两种方式，选一种即可：

- **应用自带的「导出收藏 / 导入收藏」**：在旧部署里导出，到新部署里导入。不带账号，图标会重新下载。
- **迁移脚本 `backend/scripts/migrate_from_postgres.py`**：直接读旧库，把 `users`、`categories`、`websites` 三张表并入 SQLite，带账号与密码，保留顺序与时间；登录状态不迁移，迁移后重新登录。默认只演练，加 `--apply` 才写，写之前自动备份。它是并入而不是覆盖：同名账号、同名分类、同 URL 的网站以 SQLite 里已有的为准。

目标库必须是新版后端启动过一次的库。脚本按这个顺序找它：`--sqlite` 指定的路径 → 环境变量 `POSTGRES_SQLITE_DB_PATH` → 当前目录下的 `db_data/my_navi.sqlite3`。脚本读的是进程的环境变量，不读 `.env`，`uv run` 也不会替它加载 `.env`：所以只在 `.env` 里改过这个变量的话，在本机的 `backend/` 下运行时仍然要带 `--sqlite`，或者先在 shell 里 `export` 它。下面的命令都在 `backend/` 下执行，`<…>` 换成自己的值。

**1. 连到旧库**（三选一，目的是拿到一个 DSN。用户名、库名、密码就是旧 `.env` 里的 `POSTGRES_USER`、`POSTGRES_DB`、`POSTGRES_PASSWORD`）

- **服务器上临时发布端口，本机开 SSH 隧道**：适合先在本机把数据迁好，再把 `backend/db_data/` 部署上去。升级前的编排文件里，`db` 服务的 `ports` 两行是注释掉的，取消注释并只绑本机，不要把数据库暴露到公网：

  ```yaml
      ports:
        - "127.0.0.1:5432:5432"
  ```

  ```bash
  docker-compose --profile postgres up -d db        # 服务器上，让端口生效
  ssh -N -L 15432:127.0.0.1:5432 用户名@服务器地址     # 本机
  ```

  迁完把这两行重新注释掉。DSN 里的主机和端口写 `127.0.0.1:15432`。服务器上 5432 被别的数据库占着的话，把上面那一行里主机侧的端口，也就是 `127.0.0.1:` 后面紧跟的那个 `5432` 改成别的，SSH 隧道那一行里 `127.0.0.1:` 后面的端口跟着改成一样的。
- **`pg_dump` 导出，恢复到一个连得到的 PostgreSQL**（比如本机的开发库）再迁移：

  ```bash
  docker-compose --profile postgres exec -T db pg_dump -U <数据库用户名> <数据库名> > my_navi.sql   # 服务器上导出
  psql -h <主机> -U <用户名> -d <空库> -f my_navi.sql                                              # 恢复
  ```

  DSN 指向恢复后的那个库。
- **在服务器的 api 容器里执行**，主机写 `db`（旧编排里的数据库服务，端口 5432）。

  **升级的顺序**（这种做法依赖一个前提）：迁移要在新版的 api 容器里跑，它连的 `db` 只能是旧编排留下的数据库容器 `mynavi-db`。新版编排里已经没有这个服务，它成了一个孤儿容器——不带 `--remove-orphans` 时它还在跑，带了、或者先 `down` 过，它就没有了。所以：

  1. 先别 `docker-compose down`，也别删掉数据库容器；
  2. `git pull`；
  3. `docker-compose up -d`，**不要带 `--remove-orphans`**；
  4. 按下面在 api 容器里迁移；
  5. 确认无误后再 `docker-compose down --remove-orphans`。数据目录 `depends/pgdata/` 再留一段时间，确定不需要回退了再删。

  镜像里已经带了脚本要用的依赖，直接用它的 Python（仓库的 Dockerfile 从第一个提交起就把它装在 `/root/.venv` 里；2026-11-16 的 `854742a` 之后构建的镜像改按锁文件安装，依赖版本更固定）。DSN 先存进一个只有自己能读的文件，再用命令替换传进去。这样它不进 shell 历史；迁移跑着的这段时间里它出现在 `docker-compose` 进程的参数里（`ps` 能看到），跑完就没有了：

  ```bash
  read -rs MYNAVI_PG_DSN     # 在服务器上、编排文件所在的目录执行：粘贴 DSN 后回车，屏幕不回显
  DSN_FILE=$(mktemp)         # 新建一个只有自己能读的临时文件
  trap 'rm -f "$DSN_FILE"' EXIT  # 之后不管是正常结束、中途出错还是按 Ctrl-C，这个带密码的文件都会被删掉
  printf '%s' "$MYNAVI_PG_DSN" > "$DSN_FILE"
  unset MYNAVI_PG_DSN
  docker-compose exec -e MYNAVI_PG_DSN="$(cat "$DSN_FILE")" \
    api /root/.venv/bin/python scripts/migrate_from_postgres.py            # 先演练
  docker-compose exec -e MYNAVI_PG_DSN="$(cat "$DSN_FILE")" \
    api /root/.venv/bin/python scripts/migrate_from_postgres.py --apply    # 确认无误再正式迁移
  rm "$DSN_FILE"
  ```

  编排文件里的 `env_file` 会把 `.env` 里的变量带进容器环境，`POSTGRES_SQLITE_DB_PATH` 在这里自动生效，不用另外传。如果提示找不到 `/root/.venv/bin/python`，说明这个镜像不是用仓库的 Dockerfile 构建的，改用前两种做法。

三种做法都要求旧的 PostgreSQL 能连得上：旧部署还在运行，或者用原来的数据目录 `depends/pgdata/` 重新启动。重新启动用一次性容器：镜像、环境变量、数据目录与网络别名都照旧编排来（在编排文件所在的目录执行，`<…>` 换成旧 `.env` 里的值；数据库容器 `mynavi-db` 还在、只是停了的话直接 `docker start mynavi-db`，不用重建）：

```bash
docker network ls | grep mynavi-network      # 网络名：旧编排里叫 mynavi-network，compose 会给它加项目名前缀
docker run -d --name mynavi-db \
  --network <上面查到的网络名> --network-alias db \
  -v "$PWD/depends/pgdata:/var/lib/postgresql/data" \
  -e POSTGRES_DB=<数据库名> -e POSTGRES_USER=<用户名> -e POSTGRES_PASSWORD=<密码> \
  postgres:16
```

**2. 演练**（只算不写，打印每张表会插入、跳过、映射多少行）

```bash
read -rs MYNAVI_PG_DSN    # 粘贴 DSN 后回车：屏幕不回显，也不进 shell 历史
export MYNAVI_PG_DSN
uv run python scripts/migrate_from_postgres.py
```

DSN 走环境变量时，密码不出现在命令行参数里；用 `read -rs` 读入是为了它也不进 shell 历史——`export MYNAVI_PG_DSN='…密码…'` 这种写法本身就会被记进历史。也可以用 `--pg-dsn` 传，那样密码在命令行参数里。密码里有 `@ / ? # %` 这类字符时要写成 URL 编码，例如 `@` 写成 `%40`（`:` 不用编码）。

**3. 正式迁移**

```bash
uv run python scripts/migrate_from_postgres.py --apply
```

- 写入在一个事务里完成，出错会整体回滚；写之前目标库自动备份到目标库所在目录下的 `backup/`（默认是 `db_data/backup/before_pg_migration_<时间>.sqlite3`）。
- 每次 `--apply` 都会在写之前留一份备份，即使最后全部跳过、或者因为数据库被占用而失败。
- 可以重复执行，已经迁过的会跳过。
- 后端正在写数据时脚本最多等 10 秒，这期间按 Ctrl-C 要等超时才生效；停掉后端再迁移可以避开。
- 网站图标存在旧部署的 `backend/icons/` 里。加 `--icons-from <旧的 icons 目录>`，会把这次迁入的网站用到的图标拷到 `./icons/`，已有的不覆盖。
- 加 `--verbose` 逐条列出插入了什么、跳过了什么。

### v1.0.0
- ✅ 基础网站导航功能
- ✅ 用户认证系统
- ✅ 响应式界面设计
- ✅ Docker 容器化部署
- ✅ 多数据库支持
- ✅ 浅色深色自动模式
- ✅ 图标常规迷你聚合模式


## 📄 许可证

本项目采用 MIT 许可证。

---

**麦粽-MyZone** - 让网站导航更简单、更高效！
