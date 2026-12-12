# 三维星图 · 阶段 1（场景与镜头）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把首页的星团场景换成可以自由环绕的三维星图（星团按热度分布在球形空间里、航线连到主星），镜头靠近时转速变慢并显示星球名，星球和星团都容易点中；同时打通「热度」的存储和上报。

**Architecture:** 纯逻辑（布局、排名、时间膨胀、拾取、标注避让、镜头状态机）全部放进不依赖 three.js 和 DOM 的 `core/` 模块并用 vitest 测试；three.js 场景拆成 `scene/` 下的 `StarScene`（世界）、`LabelLayer`（DOM 标注），镜头由纯类的 `CameraRig` 驱动；`GalaxyView.vue` 只负责接线、指针事件、菜单和 store。另加一个只在开发环境存在的预览页，用固定模拟数据展示场景，便于不登录、不启后端就能验证。

**Tech Stack:** Vue 3 + Pinia + TypeScript + three.js 0.187（已安装，后期处理在 `three/examples/jsm/postprocessing`）；vitest 3.2.7（唯一新增的开发依赖）；后端 FastAPI + Tortoise ORM，不加依赖。

**Spec:** `docs/superpowers/specs/2026-12-08-star-map-design.md`（本计划只覆盖 §6 的阶段 1；阶段 2–5 的计划等用户试完阶段 1 的手感后再写）

## Global Constraints

- 前端不引入运行时新依赖；开发依赖只加 `vitest@^3.2.7`。本地是 Vite 5.4，vitest 4/5 不兼容。
- 后端不改 `backend/pyproject.toml` 和 `backend/uv.lock`（Docker 用 `uv sync --locked` 安装，锁文件是旧版 uv 生成的，重新生成会让构建失败）；后端不加 pytest，用真实启动加 curl 验证。
- `frontend/src/components/galaxy/core/` 下的模块不得 import three.js、Vue，不得访问 DOM。
- 布局和配色里不出现 `Math.random`，不使用环境相关的字符串哈希。
- 可调数值一律写在 `frontend/src/components/galaxy/settings.ts`，不写魔数。
- 星团主色只有一份定义（`accents.ts`），`GalaxyView.vue` 和 `Sidebar.vue` 都从它取。
- 预览页 `/dev/starmap` 只在 `import.meta.env.DEV` 下注册，模拟数据必须动态 `import()`，不得进入生产包。
- 代码注释和提交信息用中文，与仓库现状一致；工作分支 `feat/star-map`。
- 验证命令：`cd frontend && npm test`（全部单测）、`npm run type-check`、`npm run build`。
- 与设计文档的两处差异（已在文档里更新）：星团理想半径为 `R_min + 14 × √名次`，与分类总数无关；松弛分「带弹簧 120 次 + 只推开 60 次」两段。另外惯性的每秒保留量从 65% 改为 2%——按 65% 算，快速甩一下镜头会多滑 400°。
- 数据库只有 SQLite（用户 2026-12-09 决定放弃 PostgreSQL）。清理工作由 `docs/superpowers/plans/2026-12-09-sqlite-only.md` 负责，在 Task 0 之后、Task 1 之前执行；本计划不做任何 PostgreSQL 相关的验证或兼容。
- **起停服务的规矩（违反会登出用户的桌面）。** 普通用户读不到 `/root/.env`，本机起后端只能这样起，并且必须用 `setsid` 记下进程组：
  ```bash
  cd backend; export POSTGRES_SQLITE_DB_PATH=./db_data/starmap_dev.sqlite3 SUPERADMIN_NAME=starmap_test SUPERADMIN_PASSWORD=starmap_test_pw JWT_SECRET_KEY=starmap_test_secret RATE_LIMIT_DEFAULT_LIMIT=2000 RATE_LIMIT_LOGIN_LIMIT=100
  setsid unshare -r -m sh -c 'mount -t tmpfs tmpfs /root && exec uv run python -m app.main' > /tmp/<任务名>-backend.log 2>&1 &
  echo $! > /tmp/<任务名>-backend.pid
  # $! 在工具 shell（zsh）里可能是包装进程的组号：起完必须用 ps 核对真实的进程组再记，只按核对过的组结束进程
  ```
  停后端只结束这一个进程组：先 `kill -- -$(cat /tmp/<任务名>-backend.pid)`。uvicorn 的 reload 模式下这一步只会让 worker 退出，reloader 与 uv 会残留并继续占着 8000 端口（实测如此，属预期），所以等 3 秒后**一律再执行一次** `kill -9 -- -$(cat /tmp/<任务名>-backend.pid)`，最后用 `ss -ltnp | grep ':8000'` 确认端口已释放。`npm run dev` 同理（`setsid npm run dev > /tmp/<任务名>-vite.log 2>&1 &`），它用 `kill -- -PID` 就能结束。**禁止**按父进程或命令行模式杀进程：`kill <pid> <它的 ppid>`、`pkill -f`、`killall`、`killall5` 都不行。原因：工具调用的 shell 退出后，后台进程会被过继给桌面的 `systemd --user`；先杀了父进程再去杀「子进程的父进程」，杀到的就是它，用户的整个桌面会话会被登出（2026-12-09 发生过两次）。离线脚本只要 import `app.config`，也要包一层 `unshare -r -m`。
- 每次启动后端都会在 `backend/db_data/backup/` 生成一个热备份。启动前记下文件数，结束时只删本次新增的；`db_data/` 下的临时库一律用 `starmap_` 前缀，结束时连同 `-wal`、`-shm` 一起删除。另外，通过接口新建网站时后端会在后台下载该网站的图标、存进 `backend/icons/`（被 git 忽略），这同样是测试残留：测试前记下该目录的文件清单，结束时删除本次新增的图标文件。

## Review Focus

1. 空数据、只有一个分类、只有一颗星球时，布局函数不除以零，画面不崩，能回到全景 —— Task 5、6 的单测，Task 8 的 `?mock=small`、`?mock=empty` 检查。
2. 指针在画布外松开、触屏被系统打断（`pointercancel`）后，不残留拖动或悬停锁定状态 —— Task 9 的浏览器检查。
3. 悬停或飞行途中数据变化（增删分类、切换可见性）后，悬停与拖拽状态被清空、镜头意图保留、无异常 —— Task 8 的浏览器检查。
4. 窗口尺寸变化、浏览器缩放改变像素比后，画布、镜头、标注同步，不拉伸不错位 —— Task 13、14 的浏览器检查。
5. 很长的星球名和中文名的标注截断成一行省略号，不撑破画面、不压住邻近标注 —— Task 13 的浏览器检查。

## 文件结构

```
frontend/src/components/galaxy/
  GalaxyView.vue            接线：生命周期、指针事件、菜单、提示、store；挂 window.__starmap
  settings.ts               所有可调数值
  accents.ts                星团主色的唯一定义
  core/                     纯函数（无 three.js / Vue / DOM）
    vec.ts hash.ts direction.ts heat.ts
    clusterOrbits.ts starMapLayout.ts
    dilation.ts spherical.ts cameraRig.ts
    picking.ts labelLayout.ts
    __tests__/*.test.ts
  scene/
    StarScene.ts            three.js 世界：布局落地、每帧更新、投影、渲染
    assets.ts               贴图与几何体工厂
    background.ts           星空、星云、尘埃
    effects.ts              后期处理（辉光）
    cameraAdapter.ts        把 CameraState 写进 THREE 相机
    LabelLayer.ts           DOM 标注图层
  dev/mockData.ts           预览页的模拟数据
frontend/src/components/galaxy -> Sidebar 从 accents.ts 取色
frontend/src/main.ts, views/Home.vue   预览页路由与模拟数据注入
backend/app/heat.py, db/models.py, db/init.py, schemas.py, routers/websites.py
```

---

### Task 0: 基线

`GalaxyView.vue` 现在是未跟踪文件，上一轮重构也都没提交。先在新分支上把现状整体提交一次，留出还原点。

- [ ] **Step 1: 建分支**

```bash
git switch -c feat/star-map
```

- [ ] **Step 2: 提交现状（排除工具索引目录 `.codegraph/`）**

```bash
git add -A -- . ':(exclude).codegraph' && git commit -m "提交上一轮前端重构作为星图改造的基线"
```

- [ ] **Step 3: 确认**

运行 `git status --short && git log --oneline -2`。预期：只剩 `?? .codegraph/`；最新一条提交在 `854742a` 之上。

---

### Task 1: 测试框架与热度折算

**Files:**
- Modify: `frontend/package.json`、`frontend/package-lock.json`、`frontend/src/types/index.ts`
- Create: `frontend/src/components/galaxy/settings.ts`、`frontend/src/components/galaxy/core/heat.ts`、`frontend/src/components/galaxy/core/__tests__/heat.test.ts`

**Interfaces:**
- Produces: `decayHeat(heat: number, heatAt: number | null | undefined, now: number): number`、`heatAfterClick(同上): number`（时间戳都是毫秒）；`settings.ts` 的 `HEAT_HALF_LIFE_DAYS = 30`；`Website` 增加 `heat?: number`、`heat_at?: string | null`；npm 脚本 `test`、`test:watch`。

- [ ] **Step 1: 安装并加脚本**

`cd frontend && npm install -D vitest@^3.2.7`，在 `package.json` 的 `scripts` 里加 `"test": "vitest run"`、`"test:watch": "vitest"`。不需要单独的 vitest 配置文件。

- [ ] **Step 2: 写失败的测试**（`core/__tests__/heat.test.ts`）

```ts
import { describe, it, expect } from 'vitest'
import { decayHeat, heatAfterClick } from '../heat'

const DAY = 86_400_000

describe('热度折算', () => {
  it('没有时间戳就不衰减', () => {
    expect(decayHeat(5, null, 1_000)).toBe(5)
    expect(decayHeat(5, undefined, 1_000)).toBe(5)
  })
  it('30 天减半，60 天剩四分之一', () => {
    expect(decayHeat(8, 0, 30 * DAY)).toBeCloseTo(4)
    expect(decayHeat(8, 0, 60 * DAY)).toBeCloseTo(2)
  })
  it('时间戳在未来（时钟偏差）时热度不变', () => {
    expect(decayHeat(8, 10 * DAY, 0)).toBe(8)
  })
  it('点击后 = 折算值 + 1', () => {
    expect(heatAfterClick(8, 0, 30 * DAY)).toBeCloseTo(5)
  })
})
```

- [ ] **Step 3: 确认失败** — `npm test`，预期 `Failed to resolve import "../heat"`。
- [ ] **Step 4: 实现 `core/heat.ts`** — 折算公式 `heat × 0.5 ^ (距上次点击天数 / 30)`，时间差为负按 0 算。`settings.ts` 顶部写一行注释说明「所有可调数值集中在本文件」。
- [ ] **Step 5: 通过** — `npm test` 预期 4 个用例全过。
- [ ] **Step 6: 类型** — `types/index.ts` 的 `Website` 加上两个可选字段；`npm run type-check` 通过。
- [ ] **Step 7: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/src/types/index.ts frontend/src/components/galaxy
git commit -m "星图阶段1：加入 vitest 与热度折算纯函数"
```

---

### Task 2: 后端热度

**Files:**
- Create: `backend/app/heat.py`
- Modify: `backend/app/db/models.py`（`Website`）、`backend/app/db/init.py`、`backend/app/schemas.py`、`backend/app/routers/websites.py`

**Interfaces:**
- Produces: `POST /api/websites/{id}/visit` → `{"id": int, "heat": float}`，需要登录，网站不存在返回 404；`GET /api/websites` 每项多出 `heat: float`、`heat_at: str | null`；Python 端 `apply_heat_decay(heat: float, heat_at: datetime | None, now: datetime) -> float` 和 `local_now() -> datetime`。
- 时间统一用「不带时区的、项目配置时区（`Asia/Shanghai`，取自 `db_settings.db_config["timezone"]`）的时间」：接口里 `now = local_now()`；`apply_heat_decay` 遇到带时区的值先换成项目时区再去掉时区。原因是 Tortoise 在 `use_tz=False` 时会把库里读回的不带时区的值标注为配置时区——按「不带时区的 UTC」存会让所有热度多衰减 8 小时、接口返回的 `heat_at` 偏早 8 小时（实现时发现，已更正）。因此列表接口里的 `heat_at` 是带 `+08:00` 的 ISO 字符串。

- [ ] **Step 1: 实现**
  - `Website` 加 `heat = fields.FloatField(default=0)`、`heat_at = fields.DatetimeField(null=True)`。
  - `app/heat.py`：`HALF_LIFE_DAYS = 30` 与 `apply_heat_decay`（`heat_at` 为 `None` 直接返回 `heat`）。
  - `schemas.py`：`WebsiteOut` 加 `heat: float = 0`、`heat_at: Optional[datetime] = None`；新增 `WebsiteVisitOut(id: int, heat: float)`。
  - 路由：`visit_website(website_id: int, user: User = Depends(get_current_user))`：取记录（没有则 404）→ `heat = apply_heat_decay(...)`、`heat_at = now` → 保存 → 返回。
  - `init.py`：新增 `async def ensure_website_heat_columns()`，在 `generate_schemas` 之后、创建超管之前调用。它给**已有**的 `websites` 表补列：用 `Tortoise.get_connection("default").execute_query_dict("PRAGMA table_info(\"websites\")")` 查已有的列名，缺哪列就补哪列——`ALTER TABLE "websites" ADD COLUMN "heat" REAL NOT NULL DEFAULT 0`、`ALTER TABLE "websites" ADD COLUMN "heat_at" TIMESTAMP`。失败只记警告日志，不抛出。
- [ ] **Step 2: 本地起后端（全新 SQLite）**

```bash
cd backend && uv sync --locked          # 创建 backend/.venv，已被 gitignore；--locked 不会改 uv.lock
rm -f db_data/starmap_dev.sqlite3*
export POSTGRES_SQLITE_DB_PATH=./db_data/starmap_dev.sqlite3 \
       SUPERADMIN_NAME=starmap_test SUPERADMIN_PASSWORD=starmap_test_pw JWT_SECRET_KEY=starmap_test_secret \
       RATE_LIMIT_DEFAULT_LIMIT=2000 RATE_LIMIT_LOGIN_LIMIT=100
# 按 Global Constraints「起停服务的规矩」用 setsid 起后端（后台运行，监听 8000），PID 记到 /tmp/t2-backend.pid
curl -s http://127.0.0.1:8000/health    # {"status":"ok"}
```

- [ ] **Step 3: 接口检查**

```bash
BASE=http://127.0.0.1:8000/api
TOKEN=$(curl -s -X POST $BASE/auth/login -H 'Content-Type: application/json' -d '{"username":"starmap_test","password":"starmap_test_pw"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["access_token"])')
AUTH="Authorization: Bearer $TOKEN"
CAT=$(curl -s -X POST $BASE/categories/ -H "$AUTH" -H 'Content-Type: application/json' -d '{"name":"DEV"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')
SITE=$(curl -s -X POST $BASE/websites/ -H "$AUTH" -H 'Content-Type: application/json' -d "{\"name\":\"GitHub\",\"url\":\"https://github.com\",\"category_id\":$CAT}" | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')
curl -s -X POST $BASE/websites/$SITE/visit -H "$AUTH"; echo      # {"id":...,"heat":1.0}
curl -s -X POST $BASE/websites/$SITE/visit -H "$AUTH"; echo      # heat 2.0
curl -s $BASE/websites/ | grep -o '"heat[^,]*'                   # "heat": 2.0 和 "heat_at": "20..."
curl -s -o /dev/null -w '%{http_code}\n' -X POST $BASE/websites/999999/visit -H "$AUTH"   # 404
curl -s -o /dev/null -w '%{http_code}\n' -X POST $BASE/websites/$SITE/visit               # 401
```

- [ ] **Step 4: SQLite 旧库补列** — 停掉后端。造一个没有热度列的旧表：

```bash
cd backend && uv run python - <<'EOF'
import sqlite3
c = sqlite3.connect("db_data/starmap_old.sqlite3")
c.executescript('''
CREATE TABLE "websites" ("id" INTEGER PRIMARY KEY NOT NULL, "name" VARCHAR(255) NOT NULL, "url" VARCHAR(255) NOT NULL,
  "back_url" VARCHAR(255), "description" TEXT, "sort_order" INT NOT NULL DEFAULT 0,
  "icon" VARCHAR(255) NOT NULL DEFAULT 'default.webp', "category_id" INT, "owner_id" INT, "created_at" TIMESTAMP NOT NULL);
INSERT INTO "websites" ("name","url","created_at") VALUES ('OldSite','https://example.com','2026-01-01 00:00:00');
''')
c.commit()
EOF
```

用同一组环境变量、把 `POSTGRES_SQLITE_DB_PATH` 换成 `./db_data/starmap_old.sqlite3` 启动。预期：`GET /api/websites/` 里有 OldSite 且 `"heat": 0.0`；对它调一次 visit 返回 `1.0`；再重启一次后端，启动无报错且热度仍是 `1.0`。

- [ ] **Step 5: 清理与提交** — 停后端、删除 `db_data/starmap_*.sqlite3*`。

```bash
git add backend/app
git commit -m "星图阶段1：网站热度字段、上报接口与旧库补列"
```

---

### Task 3: 前端记录访问

**Files:**
- Modify: `frontend/src/api/websites.ts`、`frontend/src/stores/websites.ts`、`frontend/src/components/galaxy/GalaxyView.vue`、`core/heat.ts`、`core/__tests__/heat.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `heatAfterClick`；Task 2 的接口（`heat_at` 是带 `+08:00` 的 ISO 字符串）。
- Produces: `parseHeatAt(value: string | null | undefined): number | null`；`visitWebsiteApi(websiteId: number): Promise<{ id: number; heat: number }>`（`POST /api/websites/${id}/visit`，带 `getAuthHeaders()`，非 2xx 抛错）；store 动作 `recordVisit(websiteId: number): Promise<void>`，并加入 store 的返回对象；`WebsiteResponse` 加 `heat?: number`、`heat_at?: string | null`。

- [ ] **Step 1: 写失败的测试**（追加到 `heat.test.ts`）

```ts
it('带时区的时间戳按原样解析', () => expect(parseHeatAt('2026-12-08T00:00:00Z')).toBe(Date.UTC(2026, 11, 8)))
it('不带时区的时间戳按 UTC 解析（兜底行为；后端正常返回的是带 +08:00 的时间戳）', () => expect(parseHeatAt('2026-12-08T00:00:00')).toBe(Date.UTC(2026, 11, 8)))
it('解析不出来的字符串返回 null，不让 NaN 流进热度折算', () => expect(parseHeatAt('not-a-date')).toBeNull())
it('空值返回 null', () => {
  expect(parseHeatAt(null)).toBeNull()
  expect(parseHeatAt(undefined)).toBeNull()
})
```

- [ ] **Step 2: 确认失败** — `npm test`。
- [ ] **Step 3: 实现**
  - `parseHeatAt`：字符串里没有 `Z`、`+`、`−` 时区后缀就在末尾补 `Z` 再 `Date.parse`；解析出来是 `NaN` 时返回 `null`（不让 `NaN` 流进热度折算）。
  - `visitWebsiteApi`。
  - `recordVisit`：① 找不到该网站直接返回；② 本地立即生效——`heatAt = Date.now()`，`heat = heatAfterClick(旧 heat ?? 0, parseHeatAt(旧 heat_at), heatAt)`，写回 `heat` 并把 `heat_at` 设为 `new Date(heatAt).toISOString()`；③ `visitWebsiteApi(id)` 成功后**重新按 id 定位**（期间可能被刷新或删除）并把 `heat` 设为返回值；④ 任何失败都吞掉：不回滚、不提示、不抛出。
  - `GalaxyView.vue` 三处打开网站的地方先调用 `void websitesStore.recordVisit(id)` 再 `window.open`：星球单击、右键菜单「打开网站」、「打开备用链接」。
- [ ] **Step 4: 通过** — `npm test`、`npm run type-check`。
- [ ] **Step 5: 真实链路检查** — 按 Global Constraints「起停服务的规矩」用 Task 2 Step 2 的环境变量起后端（新的 `starmap_dev.sqlite3`——Task 2 的验证库收尾时已删除），再用 Task 2 Step 3 的 curl 登录、建分类、建网站 GitHub（此时它的 `heat` 是 0.0）。另起开发服务器：`cd frontend && setsid npm run dev > /tmp/t3-vite.log 2>&1 &`（同样记下 PID，按进程组结束；Vite 在 3000 端口，`/api` 代理到 8000）。用浏览器自动化打开 `http://localhost:3000/login`，以 `starmap_test / starmap_test_pw` 登录进入首页，在页面控制台执行：

```js
document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('websites').recordVisit(SITE_ID)
```

然后 `curl -s $BASE/websites/` 里 GitHub 的 `heat` 变成 `1.0`，页面 store 里该网站的 `heat` 也是 `1.0`。
- [ ] **Step 6: Commit**

```bash
git add frontend/src/api/websites.ts frontend/src/stores/websites.ts frontend/src/components/galaxy
git commit -m "星图阶段1：打开星球时上报热度"
```

---

### Task 4: 开发预览页

**Files:**
- Create: `frontend/src/components/galaxy/dev/mockData.ts`
- Modify: `frontend/src/main.ts`、`frontend/src/views/Home.vue`

**Interfaces:**
- Produces: `buildMockData(variant: 'full' | 'small' | 'empty'): { categories: Category[]; websites: Website[] }`；`mockVariantFromLocation(): 'full' | 'small' | 'empty'`（读 `?mock=`，默认 `full`）。
- `full`：20 个分类，星球数依次为 `[20, 23, 2, 2, 2, 2, 16, 12, 20, 2, 2, 4, 14, 2, 2, 4, 12, 5, 2, 2]`（共 150）。`small`：1 个分类 1 颗星球。`empty`：都没有。
- 每颗星球按序号确定性生成：`heat = (i × 37) % 29`，`heat_at` 为「现在减去 `((i × 11) % 45)` 天」，状态在五种 `ConnectionStatus` 里循环，`icon` 留空（用首字占位，不发请求）。名称从一个固定名单循环取，名单里必须包含 `仅用于开发预览的超长星球名称用来检查标注截断是否正常工作`（Task 13、14 用它查截断和生产包）。

- [ ] **Step 1: 实现**
  - `main.ts`：仅当 `import.meta.env.DEV` 时追加路由 `{ path: '/dev/starmap', name: 'dev-starmap', component: Home, meta: { requiresAuth: false, mockData: true } }`。
  - `Home.vue`：`onMounted` 里若 `route.meta.mockData` 为真，则 `const { buildMockData, mockVariantFromLocation } = await import('@/components/galaxy/dev/mockData')`，把结果写入 `websitesStore.categories`、`websitesStore.websites` 后返回；否则保持 `initData()`。
- [ ] **Step 2: 浏览器检查** — `npm run dev` 后打开 `http://localhost:3000/dev/starmap`：不跳登录页，画面里有 20 个星团；`?mock=small` 只有 1 个星团 1 颗星球；`?mock=empty` 显示「还没有星团」。控制台没有未捕获异常。
- [ ] **Step 3: 不进生产包** — `npm run build && ! grep -rl "仅用于开发预览" dist`（找不到即通过）。
- [ ] **Step 4: Commit**

```bash
git add frontend/src/main.ts frontend/src/views/Home.vue frontend/src/components/galaxy/dev
git commit -m "星图阶段1：开发用的星图预览页（模拟数据）"
```

---

### Task 5: 星团内轨道

**Files:**
- Create: `core/vec.ts`、`core/clusterOrbits.ts`、`core/__tests__/vec.test.ts`、`core/__tests__/clusterOrbits.test.ts`
- Modify: `settings.ts`（加 `LAYOUT`）

**Interfaces:**
- Produces（`vec.ts`）：`interface Vec3 { x: number; y: number; z: number }`、`vec3(x, y, z)`、`vecLength(a)`、`vecDistance(a, b)`、`vecNormalize(a)`（零向量返回 `(0, 1, 0)`）、`vecScale(a, s)`、`vecAdd`、`vecSub`、`vecDot(a, b)`、`vecLerp(a, b, t)`。
- Produces（`settings.ts`）：`LAYOUT = { planetRadius: 0.92, ringBase: 3.7, ringGap: 2.9, ringCapacityBase: 6, ringCapacityStep: 4, spreadFar: 0.75, clusterMargin: 1.8, coreBaseRadius: 1.4, coreGrowthPerPlanet: 0.1, coreGrowthCap: 8, homeStarRadius: 2.2, mapGap: 4, mapRadiusStep: 14, mapMinMargin: 6, relaxSpringIterations: 120, relaxPolishIterations: 60, relaxPush: 0.6, relaxSpring: 0.03 }`。
- Produces（`clusterOrbits.ts`）：
  - `interface PlanetRankInput { id: number; heat: number; heatAt: number | null; sortOrder: number }`
  - `rankPlanets(planets: PlanetRankInput[], now: number): PlanetRankInput[]`（新数组）
  - `ringCapacity(ring: number): number`、`packRings(count: number): number[]`（沿用现有实现）
  - `interface OrbitSlot { id: number; ring: number; slot: number; slots: number; angle: number }`；`assignOrbits(ids: number[]): OrbitSlot[]`（按给定顺序从内环往外填；`slots` 是该环实际分到的星球数——取自 `packRings`，不是环容量 `ringCapacity`——所以没填满的环也按实际颗数均匀铺开；`angle = slot / slots × 2π + ring × 0.8`）
  - `ringRadius(ring: number, spread: number): number` = `(ringBase + ring × ringGap) × spread`
  - `clusterRadius(planetCount: number): number` = 最外环半径（`spread = 1`）+ `clusterMargin`；0 颗时为 3
  - `coreRadius(planetCount: number): number` = `coreBaseRadius + coreGrowthPerPlanet × min(planetCount, coreGrowthCap)`

- [ ] **Step 1: 写失败的测试**

```ts
// clusterOrbits.test.ts（节选关键断言；DAY = 86_400_000）
it('前 6 颗在内环，第 7 颗进第二环', () => {
  const o = assignOrbits([1, 2, 3, 4, 5, 6, 7])
  expect(o[0]).toMatchObject({ id: 1, ring: 0, slot: 0, slots: 6 })
  expect(o[6]).toMatchObject({ id: 7, ring: 1, slot: 0, slots: 1 })   // 第二环只有 1 颗：slots 是实际颗数
})
it('同一环内相位均匀分布', () => {
  const o = assignOrbits([1, 2, 3])
  expect(o[1].angle - o[0].angle).toBeCloseTo((2 * Math.PI) / 3)
})
it('排在前面的星球分到内环', () =>
  expect(assignOrbits([9, 8, 7, 6, 5, 4, 3, 2, 1]).find(s => s.id === 9)!.ring).toBe(0))
it('空列表与单颗', () => {
  expect(assignOrbits([])).toEqual([])
  expect(assignOrbits([42])[0]).toMatchObject({ id: 42, ring: 0, slots: 1, angle: 0 })
})
it('星团半径：0 颗为 3，6 颗为 5.5，7 颗为 8.4', () => {
  expect(clusterRadius(0)).toBe(3)
  expect(clusterRadius(6)).toBeCloseTo(5.5)
  expect(clusterRadius(7)).toBeCloseTo(8.4)
})
it('环半径随展开程度缩放', () => {
  expect(ringRadius(1, 1)).toBeCloseTo(6.6)
  expect(ringRadius(1, LAYOUT.spreadFar)).toBeCloseTo(4.95)
})
it('核心半径随星球数增长并封顶', () => {
  expect(coreRadius(0)).toBeCloseTo(1.4)
  expect(coreRadius(2)).toBeCloseTo(1.6)
  expect(coreRadius(20)).toBeCloseTo(2.2)
})
it('rankPlanets 按折算后的热度降序，并列时按 sort_order 降序、id 升序', () => {
  const now = 100 * DAY
  const a = { id: 1, heat: 10, heatAt: now, sortOrder: 1 }
  const b = { id: 2, heat: 40, heatAt: 0, sortOrder: 99 }   // 折算后约 4.0（40 × 0.5^(100/30)）
  const c = { id: 3, heat: 10, heatAt: now, sortOrder: 5 }
  expect(rankPlanets([a, b, c], now).map(p => p.id)).toEqual([3, 1, 2])
})
```

`vec.test.ts`：`vecNormalize(vec3(3, 0, 4))` 等于 `(0.6, 0, 0.8)`、`vecNormalize(vec3(0, 0, 0))` 等于 `(0, 1, 0)`、`vecDistance(vec3(1,1,1), vec3(4,5,1))` 为 5、`vecLerp` 两端取值正确。

- [ ] **Step 2: 确认失败** — `npm test`。
- [ ] **Step 3: 实现** `vec.ts`、`clusterOrbits.ts`，并在 `settings.ts` 加 `LAYOUT`。
- [ ] **Step 4: 通过** — `npm test`、`npm run type-check`。
- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/galaxy/core frontend/src/components/galaxy/settings.ts
git commit -m "星图阶段1：向量工具与星团内轨道分配"
```

---

### Task 6: 星图布局

**Files:**
- Create: `core/hash.ts`、`core/direction.ts`、`core/starMapLayout.ts`、`core/__tests__/direction.test.ts`、`core/__tests__/starMapLayout.test.ts`

**Interfaces:**
- Consumes: Task 5 的 `vec.ts`、`clusterRadius`、`LAYOUT`；Task 1 的 `decayHeat`。
- Produces: `hashUnit(seed: number, salt: number): number`（`[0, 1)`，确定性）；`clusterDirection(id: number): Vec3`（单位向量）；
  - `interface ClusterSpec { id: number; radius: number; heat: number; sortOrder: number; planetCount: number; visible: boolean }`
  - `interface ClusterPlacement { id: number; position: Vec3; direction: Vec3; rank: number; idealRadius: number }`
  - `rankClusters(clusters: ClusterSpec[]): ClusterSpec[]`（新数组；热度降序，并列时 `sortOrder` 降序、`planetCount` 降序、`id` 升序；直接按给定的 `heat` 排序——调用方（Task 10）负责传入折算后的热度，布局模块自己不做折算）
  - `layoutStarMap(clusters: ClusterSpec[]): ClusterPlacement[]`（顺序与 `rankClusters` 一致；空输入返回 `[]`）。`direction` 是原点指向该星团的单位向量，`visible` 不参与任何计算。

- [ ] **Step 1: 写失败的测试**

```ts
// direction.test.ts
it('同样的输入得到同样的 [0,1) 内的数', () => {
  expect(hashUnit(7, 1)).toBe(hashUnit(7, 1))
  expect(hashUnit(7, 1)).not.toBe(hashUnit(7, 2))
})
it('方向是单位向量，同一个 id 结果相同', () => {
  const a = clusterDirection(7)
  expect(clusterDirection(7)).toEqual(a)
  expect(vecLength(a)).toBeCloseTo(1, 9)
})
it('上下半球都有足够多的星团，且互不相同', () => {
  const dirs = Array.from({ length: 200 }, (_, i) => clusterDirection(i + 1))
  expect(dirs.filter(d => d.y > 0.3).length).toBeGreaterThan(50)
  expect(dirs.filter(d => d.y < -0.3).length).toBeGreaterThan(50)
  expect(new Set(dirs.map(d => `${d.x},${d.y},${d.z}`)).size).toBe(200)
})

// starMapLayout.test.ts
const COUNTS = [20, 23, 2, 2, 2, 2, 16, 12, 20, 2, 2, 4, 14, 2, 2, 4, 12, 5, 2, 2]   // 与预览页一致
const spec = (id: number, radius: number, heat = 0): ClusterSpec => ({ id, radius, heat, sortOrder: 0, planetCount: 0, visible: true })
const mockSet = (): ClusterSpec[] => COUNTS.map((n, i) => spec(i + 1, clusterRadius(n)))
const byId = (out: ClusterPlacement[], id: number) => out.find(c => c.id === id)!

it('空输入返回空数组', () => expect(layoutStarMap([])).toEqual([]))
it('同样的输入必然得到同样的结果', () => expect(layoutStarMap(mockSet())).toEqual(layoutStarMap(mockSet())))
it('越热的星团离主星越近，第 0 名的理想半径就是 R_min', () => {
  const out = layoutStarMap([100, 80, 60, 40, 20, 0].map((heat, i) => spec(i + 1, 4, heat)))
  expect(vecLength(byId(out, 1).position)).toBeLessThan(vecLength(byId(out, 6).position))
  expect(byId(out, 1).rank).toBe(0)
  expect(byId(out, 1).idealRadius).toBeCloseTo(4 + LAYOUT.homeStarRadius + LAYOUT.mapMinMargin)
})
it('任意两个星团不重叠', () => {
  const set = mockSet(); const out = layoutStarMap(set)
  for (const a of set) for (const b of set) if (a.id < b.id) {
    expect(vecDistance(byId(out, a.id).position, byId(out, b.id).position))
      .toBeGreaterThanOrEqual(a.radius + b.radius + LAYOUT.mapGap - 1e-6)
  }
})
it('新增一个星团时，没被它挤到的星团原地不动', () => {
  const before = layoutStarMap(mockSet())
  const after = layoutStarMap([...mockSet(), spec(21, 8.4)])
  for (const b of before) expect(byId(after, b.id).position).toEqual(b.position)
})
it('隐藏星团照样占位：改可见性不改变任何位置', () => {
  const set = mockSet(); const all = layoutStarMap(set)
  expect(layoutStarMap(set.map((c, i) => (i % 3 === 0 ? { ...c, visible: false } : c)))).toEqual(all)
})
it('方向只由 id 决定，热度只改变远近', () => {
  const a = layoutStarMap([spec(5, 4, 100), spec(9, 4, 0)])
  const b = layoutStarMap([spec(5, 4, 0), spec(9, 4, 100)])
  const da = vecNormalize(byId(a, 5).position); const db = vecNormalize(byId(b, 5).position)
  expect(db.x).toBeCloseTo(da.x, 9); expect(db.y).toBeCloseTo(da.y, 9); expect(db.z).toBeCloseTo(da.z, 9)
  expect(vecLength(byId(b, 5).position)).toBeGreaterThan(vecLength(byId(a, 5).position))
})
it('rankClusters：热度降序，并列时 sort_order 降序、星球数降序、id 升序', () => {
  const c = [spec(3, 4, 5), spec(1, 4, 5), spec(2, 4, 9), spec(4, 4, 5)]
  c[0].sortOrder = 0; c[1].sortOrder = 2; c[1].planetCount = 7; c[3].sortOrder = 2
  expect(rankClusters(c).map(x => x.id)).toEqual([2, 1, 4, 3])
})
```

- [ ] **Step 2: 确认失败** — `npm test`。
- [ ] **Step 3: 实现** — 哈希与方向的写法是固定的（结果必须逐位可复现，测试里的「原地不动」依赖它）：

```ts
export function hashUnit(seed: number, salt: number): number {
  let x = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 0x7f4a7c15, 0xc2b2ae35)) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}
// clusterDirection(id)：y = 2 × hashUnit(id, 1) − 1，φ = 2π × hashUnit(id, 2)，
// r = √(1 − y²)，返回 (r·cosφ, y, r·sinφ)
```

`layoutStarMap` 的算法：

```
m = clusters.length；R_min = 最大 radius + homeStarRadius + mapMinMargin
按 rankClusters 排序；第 k 名：idealRadius = R_min + mapRadiusStep × √k
固有方向 = clusterDirection(id)；锚点 = 方向 × idealRadius；位置初值 = 锚点
重复 relaxSpringIterations 次：一轮松弛(带弹簧)；再重复 relaxPolishIterations 次：一轮松弛(不带弹簧)
direction = vecNormalize(position)；返回排好序的 ClusterPlacement

一轮松弛(带弹簧)：
  对每一对 (i, j)，i < j：dist = |pos[j] − pos[i]|，minD = radius_i + radius_j + mapGap
    若 dist < minD：沿连线推开各 (minD − dist) / 2 × relaxPush（dist 为 0 时连线取 (0,1,0)）
  带弹簧时：每个 pos[i] += (锚点_i − pos[i]) × relaxSpring
```

`i`、`j` 按顺序**就地更新**：推开一对后立刻写回位置，后面的 pair 用更新后的位置算；`dist` 为 0 时推开量为 `minD / 2 × relaxPush`。

控制者离线核算的参考值（不是测试断言，实现后可自行核对）：与预览页一致的 20 个星团（热度全为 0，按 id 排名）`R_min = 19.5`，松弛后各星团到原点的距离在 19.337–80.525 之间，最小的两两余量约为 0（1 号与 2 号相切）；加入第 21 个星团（半径 8.4）后其余 20 个位置逐位不变。

- [ ] **Step 4: 通过** — `npm test`、`npm run type-check`。
- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/galaxy/core
git commit -m "星图阶段1：确定性哈希、星团方向与星图布局"
```

---

### Task 7: 时间膨胀、球坐标、拾取、标注避让

**Files:**
- Create: `core/dilation.ts`、`core/spherical.ts`、`core/picking.ts`、`core/labelLayout.ts` 及对应的 `core/__tests__/*.test.ts`
- Modify: `settings.ts`（加 `CAMERA`、`DILATION`、`PICKING`、`LABELS`）

**Interfaces:**
- Produces（`settings.ts`）：
  - `CAMERA = { fov: 45, orbitSensitivity: 0.005, polarMinDeg: 8, polarMaxDeg: 172, smoothRate: 10, inertiaKeepPerSecond: 0.02, panFactor: 0.0016, minDistance: 3, maxDistanceFactor: 1.6, targetLimit: 1.3, defaultPolarDeg: 62, defaultAzimuthDeg: -35, focusFill: 0.7, overviewPadding: 1.05, flightSeconds: 1.2 }`
  - `DILATION = { nearRadii: 3, farRadii: 12, nearTimeScale: 0.04, orbitLineNear: 0.22, iconFar: 0.5, iconNear: 1, hoverClusterTimeScale: 0.15, hoverLockSeconds: 0.15 }`
  - `PICKING = { planetMinPx: 16, planetScale: 1.25, planetPadPx: 4, clusterCorePx: 20, dragThresholdPx: 8, touchDragThresholdPx: 12, dropTargetPx: 120 }`
  - `LABELS = { planetCandidateProximity: 0.3, padding: 4, fadeRate: 8, maxWidthPx: 220 }`
- Produces:
  - `dilation.ts`：`smoothstep(edge0, edge1, x)`、`proximity(cameraDistance, clusterRadius)`（`1 − smoothstep(3, 12, 距离 ÷ 半径)`）、`timeScaleFor(p)`（`1 → 0.04` 线性）、`spreadFor(p)`（`0.75 → 1`）、`orbitLineOpacityFor(p)`（`0 → 0.22`）、`iconOpacityFor(p)`（`0.5 → 1`）
  - `spherical.ts`：`interface Spherical { azimuth: number; polar: number }`（极角从 +Y 量起；镜头位置 = 目标点 + 距离 × `(sin p·cos a, cos p, sin p·sin a)`）、`sphericalFromDirection(dir: Vec3): Spherical`、`directionFromSpherical(s: Spherical): Vec3`、`shortestAngleDelta(from, to)`（落在 `(−π, π]`；用 `atan2(sin(to − from), cos(to − from))`——取模的写法在恰好相差 π 时会得到 −π）、`clampPolar(polar)`（限制到 `CAMERA.polarMinDeg`–`polarMaxDeg`）
  - `picking.ts`：`interface ScreenPoint { x: number; y: number; depth: number }`、`interface PlanetScreen extends ScreenPoint { id: number; radius: number }`、`interface ClusterScreen extends ScreenPoint { id: number; radius: number }`、`type Pick = { kind: 'planet'; id: number } | { kind: 'cluster'; id: number } | null`、`pickAt(px, py, planets: PlanetScreen[], clusters: ClusterScreen[]): Pick`、`interface PressedTarget { pick: Pick; pointer: { x: number; y: number }; object: { x: number; y: number } }`（`pointer` 是按下时指针的屏幕坐标，`object` 是该目标在按下时的屏幕坐标）、`resolveClick(pressed: PressedTarget | null, pointerUp: { x: number; y: number }, objectNow: { x: number; y: number } | null, thresholdPx = PICKING.dragThresholdPx): Pick | null`
  - `labelLayout.ts`：`interface LabelCandidate { key: string; x: number; y: number; width: number; height: number; priority: number; baseOpacity: number; forced: boolean; highlight: boolean }`、`interface Obstacle { x: number; y: number; radius: number }`、`interface LabelPlacement { key: string; visible: boolean }`、`placeLabels(candidates: LabelCandidate[], obstacles: Obstacle[], viewport: { width: number; height: number }, padding = LABELS.padding): LabelPlacement[]`（输出顺序即放置顺序：`forced` 最先，其余按 `priority` 降序、同分保持输入顺序；`x, y` 是标注矩形的**中心**，矩形为 `[x − width/2, x + width/2] × [y − height/2, y + height/2]`）

- [ ] **Step 1: 写失败的测试**

```ts
// dilation.test.ts
it('镜头在 3 倍星团半径以内接近度为 1，12 倍以外为 0', () => {
  expect(proximity(30, 10)).toBe(1)
  expect(proximity(5, 10)).toBe(1)
  expect(proximity(120, 10)).toBe(0)
  expect(proximity(999, 10)).toBe(0)
})
it('区间内单调', () => {
  expect(proximity(75, 10)).toBeGreaterThan(proximity(90, 10))
  expect(proximity(90, 10)).toBeGreaterThan(proximity(105, 10))
  expect(proximity(90, 10)).toBeGreaterThan(0)
  expect(proximity(90, 10)).toBeLessThan(1)
})
it('各系数在两端取规定值', () => {
  expect(timeScaleFor(0)).toBe(1)
  expect(timeScaleFor(1)).toBeCloseTo(0.04)
  expect(spreadFor(0)).toBeCloseTo(0.75)
  expect(spreadFor(1)).toBe(1)
  expect(orbitLineOpacityFor(0)).toBe(0)
  expect(orbitLineOpacityFor(1)).toBeCloseTo(0.22)
  expect(iconOpacityFor(0)).toBeCloseTo(0.5)
  expect(iconOpacityFor(1)).toBe(1)
})
it('星团半径为 0 时不产生 NaN', () => expect(Number.isNaN(proximity(10, 0))).toBe(false))

// spherical.test.ts
it('方向与球坐标互逆', () => {
  for (const d of [vec3(0, 1, 0), vec3(0, -1, 0), vec3(1, 0, 0), vec3(0.3, 0.5, -0.81)]) {
    const n = vecNormalize(d)
    const r = directionFromSpherical(sphericalFromDirection(n))
    expect(r.x).toBeCloseTo(n.x, 9); expect(r.y).toBeCloseTo(n.y, 9); expect(r.z).toBeCloseTo(n.z, 9)
  }
})
it('正上方的极角为 0', () => expect(sphericalFromDirection(vec3(0, 1, 0)).polar).toBeCloseTo(0))
it('最短角差落在 (−π, π]', () => {
  expect(shortestAngleDelta(0.1, -0.1)).toBeCloseTo(-0.2)
  expect(shortestAngleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6)
})
it('极角被限制在 8°–172°', () => {
  expect(clampPolar(0)).toBeCloseTo((8 * Math.PI) / 180)
  expect(clampPolar(Math.PI)).toBeCloseTo((172 * Math.PI) / 180)
})

// picking.test.ts
const P = (id: number, x: number, y: number, radius = 6, depth = 50): PlanetScreen => ({ id, x, y, radius, depth })
const C = (id: number, x: number, y: number, radius: number, depth = 100): ClusterScreen => ({ id, x, y, radius, depth })
it('很小的星球也有 16 像素的可点半径', () => {
  expect(pickAt(14, 0, [P(1, 0, 0, 2)], [])).toEqual({ kind: 'planet', id: 1 })
  expect(pickAt(18, 0, [P(1, 0, 0, 2)], [])).toBeNull()
})
it('多个命中时取离指针最近的', () =>
  expect(pickAt(10, 0, [P(1, 0, 0), P(2, 12, 0)], [])).toEqual({ kind: 'planet', id: 2 }))
it('屏幕距离并列时取更靠前的', () =>
  expect(pickAt(6, 0, [P(1, 0, 0, 6, 80), P(2, 12, 0, 6, 30)], [])).toEqual({ kind: 'planet', id: 2 }))
it('落在星团轨道盘内算点中星团', () =>
  expect(pickAt(60, 0, [], [C(3, 0, 0, 80)])).toEqual({ kind: 'cluster', id: 3 }))
it('星球优先于它所在的星团', () =>
  expect(pickAt(5, 0, [P(7, 0, 0)], [C(3, 0, 0, 80)])).toEqual({ kind: 'planet', id: 7 }))
it('什么都没点中返回 null', () => expect(pickAt(500, 500, [P(1, 0, 0)], [C(3, 0, 0, 80)])).toBeNull())
it('指针没动、目标没动：等于按下时的目标', () => {
  const pressed = { pick: { kind: 'planet', id: 1 }, pointer: { x: 100, y: 100 }, object: { x: 100, y: 100 } } as PressedTarget
  expect(resolveClick(pressed, { x: 103, y: 102 }, { x: 101, y: 100 })).toEqual({ kind: 'planet', id: 1 })
})
it('偏离目标中心按下、原地松开：算点击（指针位移按按下位置算，不是按目标中心）', () => {
  const pressed = { pick: { kind: 'planet', id: 1 }, pointer: { x: 112, y: 100 }, object: { x: 100, y: 100 } } as PressedTarget
  expect(resolveClick(pressed, { x: 112, y: 100 }, { x: 100, y: 100 })).toEqual({ kind: 'planet', id: 1 })
})
it('指针移动超过阈值：作废', () =>
  expect(resolveClick({ pick: { kind: 'planet', id: 1 }, pointer: { x: 100, y: 100 }, object: { x: 100, y: 100 } }, { x: 110, y: 100 }, { x: 100, y: 100 })).toBeNull())
it('目标自己移走了：作废，不会点错', () =>
  expect(resolveClick({ pick: { kind: 'planet', id: 1 }, pointer: { x: 100, y: 100 }, object: { x: 100, y: 100 } }, { x: 101, y: 100 }, { x: 130, y: 100 })).toBeNull())
it('没有按下记录或目标已不存在：null', () => {
  expect(resolveClick(null, { x: 0, y: 0 }, { x: 0, y: 0 })).toBeNull()
  expect(resolveClick({ pick: { kind: 'planet', id: 1 }, pointer: { x: 0, y: 0 }, object: { x: 0, y: 0 } }, { x: 0, y: 0 }, null)).toBeNull()
})

// labelLayout.test.ts
const VP = { width: 1000, height: 800 }
const L = (key: string, x: number, y: number, priority: number, forced = false): LabelCandidate =>
  ({ key, x, y, priority, width: 100, height: 20, baseOpacity: 1, forced, highlight: false })
const shown = (r: LabelPlacement[]) => r.filter(p => p.visible).map(p => p.key)
it('重叠时优先级高的留下', () => expect(shown(placeLabels([L('a', 100, 100, 1), L('b', 110, 100, 5)], [], VP))).toEqual(['b']))
it('不重叠的都留下', () => expect(shown(placeLabels([L('a', 100, 100, 1), L('b', 300, 100, 1)], [], VP))).toEqual(['a', 'b']))
it('forced 的一定显示，即使和别的重叠', () =>
  expect(shown(placeLabels([L('a', 100, 100, 9), L('b', 110, 100, 1, true)], [], VP))).toEqual(['b', 'a']))
it('让开障碍圆', () => expect(shown(placeLabels([L('a', 100, 100, 1)], [{ x: 140, y: 100, radius: 10 }], VP))).toEqual([]))
it('屏幕外的不显示', () => {
  const r = placeLabels([L('a', -200, 100, 1), L('b', 5000, 100, 1)], [], VP)
  expect(r.every(p => !p.visible)).toBe(true)
})
it('没有候选返回空数组', () => expect(placeLabels([], [], VP)).toEqual([]))
```

- [ ] **Step 2: 确认失败** — `npm test`。
- [ ] **Step 3: 实现**
  - `pickAt`：星球命中条件 `距离 ≤ max(radius × planetScale + planetPadPx, planetMinPx)`，多个命中取屏幕距离最小者，并列取 `depth` 小者；没有星球命中再看星团：`到核心的距离 ≤ clusterCorePx` 或 `≤ 轨道盘半径`，取到核心最近者。
  - `resolveClick`：按下记录为空、目标已不存在、指针位移 > 阈值、目标位移 > 阈值，任一成立返回 `null`，否则返回 `pressed.pick`。指针位移是松开位置到 `pressed.pointer` 的距离（**不是**到目标中心的距离——可点半径至少 16 像素而阈值是 8 像素，按目标中心算会让偏离中心 8 像素以上的原地点击全部作废），目标位移是 `objectNow` 到 `pressed.object` 的距离。
  - `placeLabels`：按上述顺序放置；标注矩形四周留 `padding`，与已放置的矩形或任一障碍圆相交则 `visible = false`；矩形完全在视口外也 `false`。`forced` 的候选例外：只要矩形不完全在视口外就 `visible = true`，与谁重叠都不管；而且它的矩形不算「已放置」——只保证自己显示，不会让别的候选被隐藏（测试「forced 的一定显示」要求两者都显示）。
  - `proximity`：半径为 0 时不产生 NaN——距离大于 0 时接近度为 0，距离也为 0 时同样取 0。
- [ ] **Step 4: 通过** — `npm test`、`npm run type-check`。
- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/galaxy/core frontend/src/components/galaxy/settings.ts
git commit -m "星图阶段1：时间膨胀、球坐标、屏幕拾取与标注避让"
```

---

### Task 8: 把场景拆出组件，换上镜头状态机

把 1330 行的 `GalaxyView.vue` 拆开，行为保持不变（网格布局此时原样保留，Task 10 才替换）；镜头改由纯类 `CameraRig` 驱动。这是本阶段最大的一次搬动，只做「搬家 + 镜头」，不要顺手改布局和视觉。

**Files:**
- Create: `core/cameraRig.ts`、`core/__tests__/cameraRig.test.ts`、`scene/StarScene.ts`、`scene/assets.ts`、`scene/cameraAdapter.ts`、`starmap.d.ts`（`window.__starmap` 的类型声明，只给开发钩子用）
- Modify: `frontend/src/components/galaxy/GalaxyView.vue`、`settings.ts`（`PICKING` 加 `orbitSamplePoints`）

**Interfaces:**
- Consumes: `vec.ts`、`spherical.ts`、`CAMERA`、`decayHeat`、`Pick`、`PlanetScreen`、`ClusterScreen`。
- Produces（`core/cameraRig.ts`）：
  - `interface CameraState { target: Vec3; azimuth: number; polar: number; distance: number }`
  - `interface CameraRigBounds { overviewDistance: number; mapRadius: number }`
  - `class CameraRig`：`constructor(bounds: CameraRigBounds)`；`setBounds(bounds)`；`setLens(fovRad: number, aspect: number)`；`current(): CameraState`（平滑后的当前值）；`goal(): CameraState`；`overviewState(): CameraState`（看原点、默认方位角与极角、`overviewDistance`）；`zoomRatio(): number`；`isAtOverview(): boolean`（目标值是否就是当前的全景状态，方位角差 2π 的整数倍也算）；`jumpTo(state: Partial<CameraState>)`（立即跳转，缺的字段沿用当前值）；`flyTo(state: Partial<CameraState>, seconds = CAMERA.flightSeconds)`（缺的字段沿用当时的目标值；easeInOutCubic；方位角走最短弧）；`cancelFlight()`（目标值设为当前值）；`isFlying()`；`pan(dxPx, dyPx)`；`zoom(factor, cursorNdcX = 0, cursorNdcY = 0)`；`update(dt)`。
  - `pan`：目标点减去「镜头右方向 × dx」、加上「镜头上方向 × dy」，再乘 `距离 × panFactor`；镜头右方向 = `(sin a, 0, −cos a)`，上方向 = `(−cos p·cos a, sin p, −cos p·sin a)`。目标点长度超过 `mapRadius × targetLimit` 时缩回到边界。
  - `zoom`：`新距离 = clamp(目标距离 × factor, minDistance, overviewDistance × maxDistanceFactor)`；设实际比例 `k = 新距离 ÷ 原目标距离`，目标点加上 `(右方向 × cursorNdcX × halfW + 上方向 × cursorNdcY × halfH) × (1 − k)`，其中 `halfH = 原目标距离 × tan(fov / 2)`、`halfW = halfH × aspect`；然后同样限制在包围球内。
  - 平滑：每帧向目标值按 `1 − exp(−smoothRate × dt)` 逼近。平滑只用于用户操作（环绕、平移、缩放）与取消飞行之后；**飞行期间 `current` 直接取缓动路径上的值，不经平滑**（否则到达后还会拖一段尾巴，「规定时长后到达目标」的测试不成立），飞行结束时 `current` 与目标值相等。`pan` / `zoom` 只在**飞行进行中**才取消飞行（目标值设为当前值）再叠加本次操作；没在飞行时直接在目标值上累加——否则同一帧里连续的滚轮、连续的 pointermove 会互相覆盖，只剩最后一次生效。
- Produces（`scene/cameraAdapter.ts`）：`applyCameraState(camera: THREE.PerspectiveCamera, state: CameraState): void`（位置 = 目标点 + 距离 × `directionFromSpherical`，再 `lookAt` 目标点；`camera.up` 固定为 `(0, 1, 0)`）。
- Produces（`scene/StarScene.ts`）：
  - `interface SceneCategory { id: number; name: string; sortOrder: number; visible: boolean }`、`interface SceneWebsite { id: number; categoryId: number; name: string; icon?: string; sortOrder: number; heat: number; heatAt: number | null; status: ConnectionStatus }`、`interface SceneData { categories: SceneCategory[]; websites: SceneWebsite[]; now: number }`
  - `class StarScene`：`readonly camera: THREE.PerspectiveCamera`；`constructor(canvas: HTMLCanvasElement)`；`resize(width, height)`；`setData(data: SceneData)`（整体重建，先释放旧对象）；`setStatuses(statuses: Array<{ id: number; status: ConnectionStatus }>)`；`setDimmed(keepIds: ReadonlySet<number> | null)`；`setEditMode(on: boolean)`；`update(dt: number, hover: Pick)`（每帧更新对象并渲染）；`pickByRay(ndcX, ndcY): Pick`（沿用现有的星球射线检测，Task 11 会换成屏幕拾取）；`screenPoints(): { planets: PlanetScreen[]; clusters: ClusterScreen[] }`（只返回镜头前方的目标，视图深度 ≤ 0 的不返回；`debugState()` 仍列出全部，并明确标出镜头背后的条目。星团的轨道盘半径取最外环上 `PICKING.orbitSamplePoints` 个采样点的屏幕距离的最大值——这个键由本任务加进 `settings.ts`，值为 8）；`focusView(categoryId: number | null): { state: CameraState; clusterId: number | null }`；`bounds(): CameraRigBounds`；`debugState(): StarMapDebug`；`dispose()`
  - `interface StarMapDebug { camera: CameraState; zoomRatio: number; flying: boolean; hover: Pick; clusters: Array<{ id; name; position: Vec3; radius; screen: { x; y; radius } }>; planets: Array<{ id; name; clusterId; position: Vec3; orbitRadius; screen: { x; y; radius } }> }`
  - `overviewDistance()` = 包围球半径 `÷ sin(min(fovV, fovH) / 2) × overviewPadding`；`bounds()` 的 `mapRadius` = 包围球半径。
- `GalaxyView.vue` 只保留：模板、提示、右键菜单与三个处理函数、拖拽落点、store 监听、指针事件、生命周期。每帧顺序：`rig.setBounds(scene.bounds())` → `rig.setLens(...)` → `rig.update(dt)` → `applyCameraState` → `scene.update(dt, hover)`。
- 开发钩子：`import.meta.env.DEV` 时 `window.__starmap = { rig, scene }`，卸载时删除。

- [ ] **Step 1: 写失败的测试**（`core/__tests__/cameraRig.test.ts`）

```ts
const BOUNDS = { overviewDistance: 200, mapRadius: 100 }
const HOME = { target: vec3(0, 0, 0), azimuth: 0, polar: Math.PI / 2, distance: 200 }
const run = (rig: CameraRig, seconds: number) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) rig.update(1 / 60) }

it('flyTo 在规定时长后到达目标并结束飞行', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.flyTo({ distance: 50 })
  expect(rig.isFlying()).toBe(true)
  run(rig, CAMERA.flightSeconds + 0.1)
  expect(rig.current().distance).toBeCloseTo(50, 5)
  expect(rig.isFlying()).toBe(false)
})
it('飞行途中取消：停在当前位置，之后不再移动', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.flyTo({ distance: 50 }); run(rig, 0.4); rig.cancelFlight()
  const d = rig.current().distance
  expect(d).toBeGreaterThan(50); expect(d).toBeLessThan(200)
  run(rig, 2)
  expect(rig.current().distance).toBeCloseTo(d, 5)
})
it('flyTo 只传部分字段时其余沿用当时的目标值', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.flyTo({ distance: 50 }); run(rig, 2)
  expect(rig.current().target).toEqual(HOME.target)
  expect(rig.current().azimuth).toBeCloseTo(0)
})
it('update 平滑逼近目标值', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.zoom(0.5); run(rig, 2)
  expect(rig.current().distance).toBeCloseTo(100, 3)
})
it('zoom 朝指针推进：指针在右侧时目标点向镜头右方偏移', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME); rig.setLens(Math.PI / 4, 2)
  rig.zoom(0.5, 1, 0)
  expect(rig.goal().distance).toBeCloseTo(100)
  const halfW = 200 * Math.tan(Math.PI / 8) * 2
  expect(rig.goal().target.z).toBeCloseTo(-0.5 * halfW)
  expect(rig.goal().target.x).toBeCloseTo(0)
})
it('zoom 有距离上下限', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.zoom(0.001); expect(rig.goal().distance).toBeCloseTo(CAMERA.minDistance)
  rig.jumpTo(HOME); rig.zoom(100); expect(rig.goal().distance).toBeCloseTo(200 * CAMERA.maxDistanceFactor)
})
it('pan 沿镜头的右、上方向移动目标点', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.pan(100, 0)
  expect(rig.goal().target.z).toBeCloseTo(100 * 200 * CAMERA.panFactor)
  rig.pan(0, 100)
  expect(rig.goal().target.y).toBeCloseTo(100 * 200 * CAMERA.panFactor)
})
it('目标点不会跑出全图包围球的 targetLimit 倍', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  for (let i = 0; i < 50; i++) rig.pan(500, 0)
  expect(vecLength(rig.goal().target)).toBeLessThanOrEqual(100 * CAMERA.targetLimit + 1e-6)
})
it('overviewState 是看原点的默认全景视角', () => {
  const o = new CameraRig(BOUNDS).overviewState()
  expect(o.target).toEqual(vec3(0, 0, 0))
  expect(o.distance).toBe(200)
  expect(o.azimuth).toBeCloseTo((-35 * Math.PI) / 180, 9)
  expect(o.polar).toBeCloseTo((62 * Math.PI) / 180, 9)
})
it('zoomRatio 是当前距离相对全景距离的比例', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo({ ...HOME, distance: 50 })
  expect(rig.zoomRatio()).toBeCloseTo(0.25)
})
```

- [ ] **Step 2: 确认失败** — `npm test`。
- [ ] **Step 3: 实现 `core/cameraRig.ts` 与 `scene/cameraAdapter.ts`** — 通过。
- [ ] **Step 4: 拆出 `scene/StarScene.ts` 与 `scene/assets.ts`**
  - `assets.ts`：`createHaloTexture`、`createPlanetTexture`、`createCharSprite`、`createLabelSprite`（原样搬入）。
  - `StarScene.ts`：`initScene` → 构造函数；`resize`；`disposeScene / buildScene / createPlanet` → `setData`（网格布局代码原样搬入）；`syncStatuses / applySearch` → `setStatuses / setDimmed`；`animate` 里除镜头和提示跟随之外的全部内容 → `update`，末尾渲染。沿用 `disposables` 模式。
  - 场景不再直接读 store：`GalaxyView.vue` 里新增 `buildSceneData(): SceneData`，从 `websitesStore.categories`（`visible = !isCategoryHidden(id)`）、`websitesStore.websites`（`heatAt = parseHeatAt(heat_at)`）组装，`structureKey` 变化时调用 `setData`。没有对应分类的网站不进入 `SceneData`。
- [ ] **Step 5: 改写 `GalaxyView.vue` 的镜头与事件** — 首次构建后 `rig.jumpTo(rig.overviewState())`；拖动平移改调 `rig.pan`；滚轮改调 `rig.zoom(deltaY > 0 ? 1.12 : 0.89)`；聚焦与回全景改调 `rig.flyTo(scene.focusView(id).state)`；重建场景后的镜头（Review Focus 3 的「镜头意图保留」）：之前在全景 → 飞到新的全景（空星图里新建第一个分类时镜头才不会贴在它上面）；聚焦中的星团还在 → 飞到它的位置；否则镜头保持不动，只经 `setBounds` 把距离收进新的范围。
- [ ] **Step 6: 通过** — `npm test`、`npm run type-check`、`npm run build`。
- [ ] **Step 7: 浏览器检查**（`npm run dev`，打开 `/dev/starmap`）
  - 画面内容与改造前相当：20 个星团、150 颗星球、状态色与轨道都在；控制台无异常。（星团会比改造前小一些——全景距离改成了按包围球计算，Task 10 换成三维布局后才是最终效果。）
  - `__starmap.rig.zoomRatio()` 滚轮向上后变小；拖动后 `__starmap.rig.current().target` 改变。
  - 侧边栏点一个分类：`__starmap.scene.debugState().flying` 先为 `true`，约 1.2 秒后为 `false`，`camera.target` 等于该星团的 `position`；点「回到全景」后恢复。
  - `?mock=small`、`?mock=empty` 都正常显示，无异常（Review Focus 1）。
  - **数据在交互途中变化**（Review Focus 3）：悬停一颗星球让提示出现，然后在侧边栏切换另一个分类的可见性——无异常，提示消失（悬停已清空），镜头停留在原处。先缩放或平移再切换，镜头同样停在原处。
- [ ] **Step 8: Commit**

```bash
git add frontend/src/components/galaxy
git commit -m "星图阶段1：场景拆出组件，镜头改由 CameraRig 驱动"
```

---

### Task 9: 自由环绕镜头

**Files:**
- Modify: `core/cameraRig.ts`、`core/__tests__/cameraRig.test.ts`、`frontend/src/components/galaxy/GalaxyView.vue`、`settings.ts`（`CAMERA` 加 `inertiaWindowSeconds`、`inertiaMaxRadPerSecond`、`pinchMinDistancePx`、`pinchStepLimit`）

**Interfaces:**
- Produces: `CameraRig.orbit(dxPx: number, dyPx: number)`——与 `pan` / `zoom` 同一口径：飞行进行中则取消飞行，没在飞行时在目标值上累加；`goal.azimuth += dx × orbitSensitivity`（向右拖，画面跟着手向右转——镜头绕到目标左边；与 `pan` 的方向一致）；`goal.polar = clampPolar(goal.polar − dy × orbitSensitivity)`（向下拖，画面跟手向下、镜头升高更俯视）。
- 惯性：`orbit(dx, dy)` 立即把增量应用到目标值，并把这一笔记进「拖动中」的流水；`endOrbit()`（指针松开时调用）结束拖动，按最近 `inertiaWindowSeconds`（0.1 秒）内的增量之和 ÷ 这些帧的 `dt` 之和算出松手时的角速度（这段窗口里没有增量——按住停稳后松手——速度为 0），两个轴的速度分别封顶到 `inertiaMaxRadPerSecond`（4 rad/s）；之后 `update(dt)` 每帧 `goal.azimuth += 方位角速度 × dt`、极角同理（钳到 8°–172°，被钳住时极角速度归零），速度每秒乘 `inertiaKeepPerSecond`，绝对值小于 `0.02 rad/s` 时归零。**拖动中（调过 `orbit` 还没调 `endOrbit`）不滑行**；`stopInertia()` 取消拖动与余势（`pointercancel`、`lostpointercapture` 以及 `pan` / `zoom` / `flyTo` / `jumpTo` / `cancelFlight` 时都会调它）。`CAMERA` 增加这两个键。
- `GalaxyView.vue` 的事件映射：
  - 左键拖空白处、以及普通模式下从星球上开始的拖动 → 环绕；编辑模式下**左键**从星球上开始的拖动仍是拖星球（Task 11 改造）。右键、中键、Shift + 左键即使按在星球上也是平移（按键的判断排在「是不是星球」前面）。
  - 右键拖、中键拖、Shift + 左键拖 → 平移；右键按下后没超过阈值就松开 → 右键菜单。
  - 滚轮 → `rig.zoom(滚轮系数, 指针的 NDC x, 指针的 NDC y)`。
  - 双击没有点中任何东西的位置 → 飞回全景（**不管当前是否聚焦**——没聚焦但镜头被转过时，双击空白处也要把方位角与极角复位；`focusedCategoryId` 本来就是 null 时 store 监听不会触发，要直接 `flyTo` 全景状态）；Esc → 若在聚焦就飞回全景。
  - 触屏：单指拖环绕；双指捏合缩放（朝两指中点）、双指移动平移；点按等于单击。
  - 用 `setPointerCapture`；`pointerup`、`pointercancel`、`lostpointercapture` 时结束拖动；指针离开画布时清掉悬停——有指针按着时**不**结束拖动（靠指针捕获一直拖到画布外松开为止）。窗口失焦（`blur`）、标签页隐藏（`visibilitychange`）时把活动指针按取消处理——这是拿不到 `pointerup` 时的兜底。双指手势只由前两根手指驱动；两指距离过小时不缩放，单次缩放的比值有上下限。

- [ ] **Step 1: 写失败的测试**（追加）

```ts
it('orbit 按拖动量改变方位角', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.orbit(100, 0)
  expect(rig.goal().azimuth).toBeCloseTo(100 * CAMERA.orbitSensitivity)
})
it('极角被限制在 8°–172°', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.orbit(0, -1e6); expect(rig.goal().polar).toBeCloseTo((172 * Math.PI) / 180)
  rig.orbit(0, 2e6); expect(rig.goal().polar).toBeCloseTo((8 * Math.PI) / 180)
})
it('松手后有余势，并会停下来', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.orbit(10, 0); rig.update(1 / 60); rig.endOrbit()
  const a0 = rig.goal().azimuth
  run(rig, 0.3); const a1 = rig.goal().azimuth
  expect(Math.abs(a1 - a0)).toBeGreaterThan(1e-4)
  run(rig, 3); const a2 = rig.goal().azimuth
  run(rig, 1)
  expect(Math.abs(rig.goal().azimuth - a2)).toBeLessThan(1e-6)
})
it('按住不动时不滑行；停稳后松手也没有余势', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.orbit(10, 0); rig.update(1 / 60); run(rig, 0.5)
  const a = rig.goal().azimuth
  expect(a).toBeCloseTo(10 * CAMERA.orbitSensitivity, 9)
  rig.endOrbit(); run(rig, 1)
  expect(rig.goal().azimuth).toBeCloseTo(a, 9)
})
it('余势有上限：一帧之内甩得再快，松手后滑过的角度也有界', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.orbit(600, 0); rig.update(1 / 60); rig.endOrbit()
  const a0 = rig.goal().azimuth
  run(rig, 1.5)
  const glide = Math.abs(rig.goal().azimuth - a0)
  expect(glide).toBeGreaterThan(0.9)
  expect(glide).toBeLessThan(1.05)
})
it('极角顶在边界后松手，极角没有余势；滑行撞到边界时极角速度归零', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.orbit(0, -400); rig.update(1 / 60); rig.endOrbit(); run(rig, 1)
  expect(rig.goal().polar).toBeCloseTo((172 * Math.PI) / 180, 9)
  const rig2 = new CameraRig(BOUNDS); rig2.jumpTo({ ...HOME, polar: (172 * Math.PI) / 180 - 0.1 })
  rig2.orbit(0, -400); rig2.update(1 / 60); rig2.endOrbit(); run(rig2, 1)
  expect(rig2.goal().polar).toBeCloseTo((172 * Math.PI) / 180, 9)
})
it('stopInertia 取消拖动与余势', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.orbit(10, 0); rig.update(1 / 60); rig.orbit(10, 0); rig.stopInertia()
  const a = rig.goal().azimuth
  run(rig, 1)
  expect(rig.goal().azimuth).toBeCloseTo(a, 9)
})
it('没在拖动时 endOrbit 不打断飞行', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.flyTo({ distance: 50 }); rig.endOrbit()
  expect(rig.isFlying()).toBe(true)
})
it('余势的方向与拖动方向一致', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.orbit(10, 0); rig.update(1 / 60); rig.endOrbit()
  const a0 = rig.goal().azimuth
  run(rig, 0.2)
  expect(rig.goal().azimuth).toBeGreaterThan(a0)
})
it('用户操作会取消飞行', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.flyTo({ distance: 50 }); rig.orbit(1, 0)
  expect(rig.isFlying()).toBe(false)
})
it('没在飞行时，连续操作在目标值上累加，不会互相覆盖', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.zoom(0.5); rig.zoom(0.5)
  expect(rig.goal().distance).toBeCloseTo(50)
})
it('飞行途中平移：飞行取消，之后不再向原来的目的地收敛', () => {
  const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
  rig.flyTo({ distance: 50 }); run(rig, 0.4); rig.pan(10, 0)
  expect(rig.isFlying()).toBe(false)
  const d = rig.current().distance
  run(rig, 2)
  expect(rig.current().distance).toBeGreaterThan(d - 1e-6)
})
```

- [ ] **Step 2: 确认失败** — `npm test`。
- [ ] **Step 3: 实现 `orbit` 与惯性；改写 `GalaxyView.vue` 的指针事件**
- [ ] **Step 4: 通过** — `npm test`、`npm run type-check`。
- [ ] **Step 5: 浏览器检查**（`/dev/starmap`）
  - 左右拖动 300 像素：`__starmap.rig.current().azimuth` 明显变化；上下拖动：`polar` 变化且始终在 8°–172° 之间。松手后继续滑一小段再停。
  - 把指针放在某个星团上滚轮向上：该星团在 `debugState().clusters` 里的 `screen.x / y` 基本不动（±10 像素内）、`screen.radius` 变大。
  - 右键拖动平移；右键按住不动松开弹出菜单；双击空白处回到全景；Esc 同样回到全景。
  - **在画布外松开**（Review Focus 2）：在画布内按下并拖动，把指针移到画布外松开——之后不拖动时 `rig.goal()` 不再变化；悬停一颗星球后把指针移出画布——提示消失、`debugState().hover` 为 `null`。
- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/galaxy/core frontend/src/components/galaxy/GalaxyView.vue frontend/src/components/galaxy/settings.ts
git commit -m "星图阶段1：可自由环绕、朝指针推进的镜头"
```

---

### Task 10: 三维星图进场景

**Files:**
- Create: `frontend/src/components/galaxy/accents.ts`
- Modify: `scene/StarScene.ts`、`frontend/src/components/galaxy/GalaxyView.vue`、`frontend/src/components/layout/Sidebar.vue`、`settings.ts`

**Interfaces:**
- Consumes: Task 6 的 `layoutStarMap`、`rankClusters`、`ClusterSpec`、`hashUnit`；Task 7 的 `sphericalFromDirection`、`clampPolar`、`CAMERA`。
- Produces: `accents.ts` 导出 `ACCENTS`（现有的八个颜色）和 `accentForCategory(id: number): string` = `ACCENTS[Math.floor(hashUnit(id, 7) * 8) % 8]`。
- Produces（`settings.ts`）：`LAYOUT` 加 `mapMinRadius: 16`；新增一组 `RENDER = { homeStarColor: 0xfff1d6, homeStarHaloScale: 4, homeStarHaloOpacity: 0.85, routeBaseOpacity: 0.08, routeHeatOpacity: 0.3, coreDropScale: 1.5 }`（Task 14 往这一组里补其余的渲染参数）。
- `StarScene` 的变化：
  - `setData` 用星图布局替换网格：对**全部**分类生成 `ClusterSpec`（`radius = clusterRadius(该分类的星球数)`、`heat = Σ decayHeat(星球)`、`sortOrder`、`planetCount`、`visible`），`layoutStarMap` 后把星团组摆到 `position`。隐藏的星团整组 `visible = false`，不参与拾取。
  - 星团核心的半径改用 `coreRadius(星球数)`（取代原来固定的 1.4 倍缩放），呼吸发光的效果保留。
  - 星团的轨道面垂直于航线：`axis = placement.direction`，用 `axis` 构造两个正交基向量 `u`、`v`（`axis` 接近 `(0, ±1, 0)` 时用 `(1, 0, 0)` 起手），星球位置 = `cos(angle) × r × u + sin(angle) × r × v + 浮动 × axis`。可以给每个星团加一个由 `hashUnit(id, 11)` 决定的固定小倾角（不超过 25°），让轨道面朝向更有变化。
  - 新增主星（原点处，半径 `LAYOUT.homeStarRadius`，暖白色自发光球加一个小的光晕精灵）和航线（每个可见星团一条从原点到核心的细线，颜色取星团主色，不透明度 `0.08 + 0.3 × 热度占比`，热度占比 = 该星团热度 ÷ 最热星团热度，没有热度时全部取 0.08）。主星和它的光晕不受雾的影响（两种材质都设 `fog: false`）：全景距离约 236 时雾会把主星染成灰色（浏览器检查发现）。航线照常受雾影响，作为纵深线索。
  - `overviewDistance()`、`bounds()` 的包围球 = 各可见星团的 `|position| + radius` 的最大值，且不小于 `LAYOUT.mapMinRadius`（16）。没有星团时镜头也要退到能看见一颗大小适中的主星——浏览器检查发现，按下限 2.2 算，空星图（新账号第一次打开就是这样）里主星占满整屏。
  - `GalaxyView.vue` 的空状态提示（图标、「还没有星团」、操作说明）加一层半透明深色圆角底：它盖在主星上，不加底时浅色文字压在暖白色主星上读不出来。
  - `focusView(categoryId)`：`spherical = clampPolar(sphericalFromDirection(placement.direction))`（镜头停在星团外侧、沿航线回望主星），`distance = clusterRadius ÷ (focusFill × min(tan(fovV / 2), tan(fovH / 2)))`。全景用 `rig.overviewState()` 的方位角与极角（通过返回的 `state` 体现）。
  - `debugState()` 的每个星团增加 `rank: number`、`accent: string`。
- `Sidebar.vue`：删掉手抄的 `ACCENTS` 与 `accentColor(index)`，改用 `accentForCategory(category.id)`。

- [ ] **Step 1: 实现 `accents.ts`**，`GalaxyView.vue` / `StarScene.ts` 与 `Sidebar.vue` 改用它。
- [ ] **Step 2: 实现 `setData` 的星图布局、主星、航线、轨道面朝向**，更新 `overviewDistance`、`bounds`、`focusView`、`debugState`。
- [ ] **Step 3: 通过** — `npm test`、`npm run type-check`、`npm run build`。
- [ ] **Step 4: 浏览器检查**（`/dev/starmap`，在控制台读 `__starmap.scene.debugState()`）
  - `clusters.length === 20`；`rank` 为 0 的星团，其 `position` 的长度是所有星团里最小的。
  - 任意两个可见星团：`position` 间的距离 ≥ 两个 `radius` 之和 + 4 − 0.001。
  - 在侧边栏隐藏一个分类再显示：其余星团的 `position` 逐值不变。
  - 侧边栏每个分类前的圆点颜色，与 `debugState()` 里同 `id` 星团的 `accent` 一致（读取圆点的 `backgroundColor` 并转成十六进制比较）。
  - 截图里能看到中心的主星、每个星团一条连线通向主星；星团的轨道面朝向各不相同。
  - 聚焦一个星团并等飞行结束：`rig.current()` 对应的镜头位置 ≈ `position + direction × distance`（把 `spherical` 换算成方向后比较，误差 < 0.5），`camera.target` 等于 `position`。（Task 14 起镜头方向再向上升起 15°，届时按偏转后的方向核对。）
  - `?mock=small`：只有一个星团，位于 `R_min` 处；`?mock=empty`：只有主星，无异常，`bounds().mapRadius` 为 16，主星直径约 100 像素（1280 × 800），空状态提示读得出来。
  - 全量数据（20 个分类）的全景里主星是暖白色，不是灰色。

这个任务之后、Task 11 完成之前，编辑模式里拖动星球会不准（它还沿旧的水平面拖动），不用处理。

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/galaxy frontend/src/components/layout/Sidebar.vue
git commit -m "星图阶段1：星团改为三维星图布局，加入主星与航线，星团主色按分类固定"
```

---

### Task 11: 屏幕空间拾取与点击语义

**Files:**
- Modify: `scene/StarScene.ts`、`frontend/src/components/galaxy/GalaxyView.vue`、`core/picking.ts`、`core/__tests__/picking.test.ts`

**Interfaces:**
- Consumes: Task 7 的 `pickAt`、`resolveClick`、`PressedTarget`、`PICKING`。
- 接手 Task 8 时的三条注意：悬停星团时 `hover` 要是 `{ kind: 'cluster', id }`（`GalaxyView.vue` 的 `setHover` 现在会把星团丢成 `null`，要改）；右键星团菜单原来靠 `pickByRay` 的平面求交，换成 `pickAt` 后不能丢；镜头背后的目标不参与拾取（`screenPoints()` 已经不返回它们，不要再从别处取）。
- Produces（`StarScene` 新增，并删除 `pickByRay`）：`beginPlanetDrag(id: number): void`（记下「过该星球当前位置、垂直于视线」的平面并冻结它的公转）、`dragPlanetTo(id: number, ndcX: number, ndcY: number): boolean`（返回星球是否被挪到了指针上：没在拖这颗星球、它已不在场景里、射线与拖拽平面没有交点时为 `false`）、`setDropTarget(clusterId: number | null): void`（高亮目标星团的核心，沿用现有的放大效果）、`endDrag(): void`（清掉高亮，星球回到公转位置）。`dragPlanetOnPlane` 一并删除。
- `screenPoints()` 里星团的 `radius` 加封顶（规则见 Step 1）。
- Produces（`core/picking.ts`，各带单测）：
  - `silhouetteRadius(radius: number, depth: number, pixelsPerUnitAtDepth: number): number`——球在屏幕上可见轮廓的半径：`depth <= radius`（镜头在球内或球面上）时为 `Infinity`，否则 `radius ÷ √(depth² − radius²) × pixelsPerUnitAtDepth × depth`（焦距 = 每单位像素数 × 距离；屏幕半径 = 焦距 × tan α，sin α = radius ÷ depth）。球面比球心更靠近镜头，轮廓比「半径 × 球心处的每单位像素数」略大（半径 1.5、距离 4 时约 391 像素对 362 像素）。
  - `orbitDiscRadius(sampleMaxDistance: number, capPx: number, coreSilhouettePx: number): number`——`max(coreSilhouettePx, min(sampleMaxDistance, capPx))`。
  - `pickDropTarget(at: { x: number; y: number }, clusters: ClusterScreen[], excludeClusterId: number, maxDistancePx: number = PICKING.dropTargetPx): number | null`——离 `at` 不超过 `maxDistancePx` 的星团里离 `at` 最近的一个，屏幕距离并列取 `depth` 小者；排除 `excludeClusterId`；没有则 `null`。
- `GalaxyView.vue` 的指针逻辑：
  - 指针移动：`pickAt(x, y, ...scene.screenPoints())` 得到悬停目标；星球 → 光标 `pointer` + 提示；星团 → 光标 `pointer`；否则 `grab`。
  - 按下：记录 `PressedTarget`（拾取结果、按下时指针的屏幕坐标 `pointer`、该目标当时的屏幕坐标 `object`）。编辑模式下按在星球上则它是拖拽候选。
  - 松开：`resolveClick(pressed, 松开位置, 该目标当前的屏幕坐标)`。结果为星球 → 普通模式打开网站（先 `recordVisit`）、编辑模式打开编辑对话框；结果为星团 → 聚焦该星团。
  - 拖动阈值 8 像素，触屏 12 像素（`event.pointerType === 'touch'`）。
  - 右键菜单：按右键时的拾取结果，星球菜单或星团菜单。
  - 编辑模式拖星球（设计文档 §5.10）：超过阈值后 `beginPlanetDrag`；移动时 `dragPlanetTo(id, 指针 NDC)`，目标星团用 `pickDropTarget(指针的画布像素, screenPoints().clusters, 被拖星球所在的星团 id)`（那个 id 在按下时从同一次 `screenPoints()` 里记下），调用 `setDropTarget`；`dragPlanetTo` 返回 `false`（星球没跟上指针）时落点置空。松开后用现有的 `applyDrop` 提交。`endDrag` 在提交之前调用是现有顺序：星球先回到原轨道，请求成功后随重建出现在新星团——真实后端下的观感留到 Task 15 的真实数据联调里看。

- [ ] **Step 1: 实现 `StarScene` 的四个拖拽方法（删掉 `pickByRay`、`dragPlanetOnPlane`）和 `screenPoints` 的星团半径封顶**。轨道盘在屏幕上的半径取「核心到最外环上 8 个采样点的屏幕距离」的最大值，镜头背后的采样点不算（现有实现已经如此）。但镜头贴近轨道面时，刚好在镜头前方的采样点会投影到画面外很远：离线核算过，镜头停在轨道面内、离核心 1.02 倍环半径处时，这个最大值是 4802 像素，等于整屏命中。所以给半径封顶：不超过该星团**聚焦时**轨道盘在屏幕上的半径 = `orbitRadius × 每单位像素数(聚焦距离)`，每单位像素数 = `画布高 ÷ 2 ÷ (tan(fovV ÷ 2) × 距离)`；聚焦距离与 `focusView` 是同一个公式，抽一个私有方法两处共用。聚焦视角下各采样点的视图深度都等于核心的视图深度，这个封顶恰好等于原来的值，不会削掉正常的轨道盘（1280 × 800 下，`?mock=small` 的星团约 188 像素）。不再另加「视图深度小于核心视图深度的某个比例就排除」的规则：封顶已经把上限管住，再加一个比例只多一个要调的数，个别角度下算出的半径也只在封顶以内略有出入。封顶之后再与核心可见轮廓的屏幕半径（`silhouetteRadius(coreRadius, 核心的视图深度, 核心处的每单位像素数)`，即 `orbitDiscRadius`）取较大者：镜头比聚焦距离更近时，核心在屏幕上比封顶值还大，看得见的那部分核心都应该点得中（浏览器检查发现：镜头离核心 4 个单位时，核心的屏幕半径约 362 像素，可点范围却只有 188 像素，核心的外圈点不动）。
- [ ] **Step 2: 改写 `GalaxyView.vue` 的拾取、点击、右键、编辑拖拽**
- [ ] **Step 3: 通过** — `npm test`、`npm run type-check`。
- [ ] **Step 4: 浏览器检查**（`/dev/starmap`）
  - 在 `?mock=small` 里（全景）量三下，坐标每次点之前现读（星球在公转）。可点半径 = max(渲染半径 × 1.25 + 4, 16)，全景下约 24–27 像素。从那颗星球的屏幕位置朝**背离核心的一侧**偏 12 像素处点击：打开了该网站；同一方向偏 20 像素处（已超出渲染半径、仍在可点半径内）：仍打开该网站；朝核心方向偏 36 像素处（超出可点半径，落在轨道盘里）：没有打开网站，而是飞向该星团。「打开网站」的判法：点击前把页面里的 `window.open` 换成只做记录的函数，点击后看记录，不去等新页面。
  - 点击星团核心或轨道盘内的空白：飞向该星团；指针移到轨道盘内时 `debugState().hover` 是 `{ kind: 'cluster', id }`，光标是 `pointer`。
  - 镜头贴近轨道面：在 `?mock=small` 里用 `rig.jumpTo` 把镜头放到星团的轨道面内、离核心 4 个单位处、看向核心。此时 `screenPoints().clusters[0].radius` 约等于核心可见轮廓的屏幕半径（1280 × 800 下约 391 像素；只有 1 颗星球的星团，核心半径 1.5；按球心深度算是 362 像素，可见轮廓略大），而不是采样点算出的几千像素；指针移到离核心 400 像素的空白处时 `hover` 仍是 `null`，单击后也没有聚焦；点核心上离中心 300 像素处则聚焦该星团。再退到离核心 8 个单位处，`radius` 不超过聚焦时的轨道盘半径（约 188 像素）。
  - 在星球上按下、移动 10 像素后松开：没有打开网站，而是变成了环绕。
  - 右键星球弹出星球菜单，右键星团空白处弹出星团菜单。
  - 编辑模式（右上角铅笔）：默认数据（20 个分类）里先聚焦「开发工具」，把它的一颗星球朝「设计创意」的核心拖过去（指针离那个核心 120 像素以内），途中「设计创意」的核心放大；松开后有 toast 提示。预览页没有后端时上报会失败，提示是「N 个星球移动失败」——这是预期的，确认拖拽过程中目标星团有高亮、松开后星球回到原位即可。
  - 悬停一颗星球时它的提示跟随，指针移到它的名字标注上（Task 13 之后才适用，此处跳过）。
- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/galaxy
git commit -m "星图阶段1：屏幕空间拾取、点星团聚焦、编辑模式拖拽适配立体布局"
```

---

### Task 12: 时间膨胀与悬停锁定

**Files:**
- Modify: `scene/StarScene.ts`、`core/dilation.ts`、`core/__tests__/dilation.test.ts`

**Interfaces:**
- Consumes: Task 5 的 `rankPlanets`、`assignOrbits`、`ringRadius`；Task 7 的 `proximity`、`timeScaleFor`、`spreadFor`、`orbitLineOpacityFor`、`iconOpacityFor`、`DILATION`。
- Produces（`core/dilation.ts`）：`proximityForView(cameraDistance: number, clusterRadius: number, aspect: number): number` = `proximity(cameraDistance × min(1, aspect), clusterRadius)`。聚焦距离按较小的视场角算，竖屏时镜头离星团更远（宽高比 0.46 的手机竖屏约 7.5 倍星团半径，横屏是 3.45 倍）；不折算的话竖屏聚焦后接近度只有约 0.5，几乎没有时间膨胀。场景里一律用它，`aspect` 取画布宽 ÷ 高；横屏（`aspect ≥ 1`）时它与 `proximity` 相同。
- 顺带收尾（Task 10 审查留下的两条，行为都不变）：(a) 场景里画环用的 `RING_BASE` / `RING_GAP`（`StarScene.ts` 顶部）是 `core/clusterOrbits.ts` 里 `ringRadius` 的副本；换成 `assignOrbits` / `ringRadius` 之后删掉副本，画出来的环与 `cluster.radius` 只剩一个来源。(b) `StarScene` 里「跳过隐藏星团」的判断散在约 8 处遍历里，收成一个入口（如生成器 `shownClusters()` / `shownPlanets()`），各遍历点只认它。
- 星球的轨道分配改为按名次：`setData` 时对每个星团的星球先 `rankPlanets`（`now` 取 `SceneData.now`），再 `assignOrbits`。
- 每帧对每个星团：`p = proximityForView(镜头到星团中心的距离, 星团半径, 画布宽高比)`；`timeScale = timeScaleFor(p)`，若悬停的是这个星团（没有悬停到具体星球）则再乘 `hoverClusterTimeScale`；`spread = spreadFor(p)`；轨道线不透明度、图标不透明度取对应函数值。
- 悬停锁定的星球：自己的速度倍率用指数平滑降到 0，时间常数 `hoverLockSeconds`；不再是悬停目标后恢复到所在星团的倍率。
- `debugState()`：星团增加 `proximity`、`timeScale`；星球增加 `timeScale`。

- [ ] **Step 1: 写失败的测试**（追加到 `dilation.test.ts`）：`proximityForView(50, 10, 1.6)` 等于 `proximity(50, 10)`；`proximityForView(74.6, 10, 0.462)` > 0.99（竖屏聚焦距离 7.46 倍半径）；`proximityForView(350, 10, 0.462)` 为 0（竖屏全景距离）；`aspect` 为 2 时结果与 `aspect` 为 1 相同。确认失败后实现 `proximityForView`。
- [ ] **Step 2: 实现轨道按名次分配、每帧的时间膨胀、环展开、悬停锁定**，扩展 `debugState`。
- [ ] **Step 3: 通过** — `npm test`、`npm run type-check`、`npm run build`。
- [ ] **Step 4: 浏览器检查**（`/dev/starmap`）
  - 全景时每个星团的 `proximity` 都 ≤ 0.3、`timeScale` ≥ 0.7；聚焦任意一个星团并等稳定后，它的 `proximity` > 0.99、`timeScale` ≤ 0.06。
  - 把视口改成 600 × 1000 再聚焦一个星团：它的 `proximity` 仍 > 0.99、`timeScale` ≤ 0.06（竖屏折算）。
  - 把指针停在聚焦星团的一颗星球上 1 秒：它的 `timeScale` < 0.01，同星团其它星球的 `timeScale` 仍 ≤ 0.06；移开指针后恢复。
  - 同一颗星球：指针停上去 0.4 秒，它的屏幕位置移动不到 2 像素。`resolveClick` 把「目标位移超过 8 像素」判成拖拽，Task 11 时聚焦下星球每秒走约 60 像素、按下超过约 0.13 秒点击就作废；时间膨胀加悬停锁定之后应当不再发生。
  - 聚焦后最内环星球的 `orbitRadius` 约 3.7；全景时约 2.775。
  - 同一星团里 `heat` 折算后最高的星球在最内环（取 `debugState().planets` 按 `clusterId` 分组，与 mock 数据的热度对照）。

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/galaxy
git commit -m "星图阶段1：时间膨胀、环展开与悬停锁定"
```

---

### Task 13: DOM 标注图层

**Files:**
- Create: `scene/LabelLayer.ts`
- Modify: `scene/StarScene.ts`、`scene/assets.ts`（删除 `createLabelSprite` 及随之不再使用的常量）、`frontend/src/components/galaxy/settings.ts`（`LABELS` 增补）、`frontend/src/components/galaxy/GalaxyView.vue`、`core/labelLayout.ts` 与 `core/__tests__/labelLayout.test.ts`（`labelKey`、`parseLabelKey` 及其单测）

**Interfaces:**
- Consumes: Task 7 的 `placeLabels`（在 `core/labelLayout.ts`）、`Obstacle`、`LABELS`；`core/picking.ts` 的 `silhouetteRadius`；`core/heat.ts` 的 `decayHeat`；`core/dilation.ts` 的 `iconOpacityFor`。
- Produces（`core/labelLayout.ts` 增补，先写单测）：`labelKey(kind: 'cluster' | 'planet', id: number): string`（→ `cluster:3` / `planet:12`）；`parseLabelKey(key: string): Pick | null`（格式不对——段数不是 2、`kind` 不是这两个、`id` 不是正整数——返回 `null`）。
- Produces（`scene/LabelLayer.ts`）：
  - `interface LabelItem { key: string; kind: 'cluster' | 'planet'; text: string; detail?: string; accent?: string }`（`key` 形如 `cluster:3`、`planet:12`；`detail` 是星团的星球数）
  - `interface LabelFrame { key: string; x: number; y: number; priority: number; baseOpacity: number; forced: boolean; highlight: boolean }`——`(x, y)` 是标注**顶边中点**的锚点（画布坐标，CSS 像素）
  - `class LabelLayer`：`constructor(container: HTMLElement)`；`onHover: ((key: string | null) => void) | null`；`onPointerDown: ((event: PointerEvent, key: string) => void) | null`；`sync(items: LabelItem[])`（集合或文字变化时增删、改写节点，并重新量尺寸）；`update(frames: LabelFrame[], obstacles: Obstacle[], viewport: { width: number; height: number }, dt: number)`；`dispose()`
  - 每个节点带 `data-label="<key>"` 与 `data-highlight="true|false"`；容器 `pointer-events: none`，节点 `pointer-events: auto`、`touch-action: none`、`cursor: pointer`。节点位置用 `transform: translate3d(x, y, 0) translateX(-50%)`（居中交给 CSS，不用缓存的宽度去减：字体加载前后宽度会变）；不透明度按 `LABELS.fadeRate`（每秒）线性逼近目标值，为 0 时 `visibility: hidden`；`forced` 的节点 `z-index: 2`。`frames` 里没有的 key 目标不透明度为 0。节点尺寸在 `sync` 之后读一次 `offsetWidth / offsetHeight` 缓存起来（避让时的矩形用它），字体加载完成后（`document.fonts.ready`，图层已释放则跳过）再量一次；每帧只写 `transform`、`opacity`，不读布局。
  - 文字单行，节点 `max-width: LABELS.maxWidthPx`（`box-sizing: border-box`），超出显示省略号：星球标注的节点自身是截断盒；星团标注里只有名称的 `<span>` 截断，圆点和星球数始终可见。
- `StarScene` 新增：
  - `attachLabels(container: HTMLElement): LabelLayer`（创建图层，之后从只读属性 `labels` 取；`dispose()` 时一并释放）。
  - `labelItems(): LabelItem[]`（`setData` 之后有效）：显示着的星团各一条 `cluster:<id>`（`text` 名称、`detail` 星球数、`accent` 主色），它们里面的星球各一条 `planet:<id>`。
  - `clusterSummary(categoryId: number): { name: string; planetCount: number; statusCounts: Array<{ status: ConnectionStatus; count: number }> } | null`（星团不在场景里或被隐藏时为 `null`）。
  - `setFocus(categoryId: number | null)`：GalaxyView 在重建之后、聚焦状态变化时调用。
  - `update` 内部每帧（挂了图层时）算标注帧并驱动图层，全部复用缓冲、不新分配对象：
    - 锚点：星团标注在核心正下方——`(核心.x, 核心.y + corePx + LABELS.anchorGapPx)`，`corePx = silhouetteRadius(核心基准半径, 核心的视图深度, 该深度上每单位长度的像素数)`；星球标注在星球正下方——`(星球.x, 星球.y + 星球屏幕半径 + LABELS.leaderPx)`，星球屏幕半径与 `screenPoints()` 同一算法。镜头背后的对象不输出。
    - 障碍圆：各星团核心（半径 `corePx`）、屏幕半径大于 `LABELS.obstaclePlanetPx` 的星球（半径取它的屏幕半径）。
    - 星团标注帧：`baseOpacity: 1`；**聚焦中（`setFocus` 的值非 `null`）不输出任何星团标注帧，悬停着的除外**——聚焦星团的名字由标牌显示，其余的淡出。不聚焦时全部参与排布。
    - 星球标注帧：只在所在星团 `proximity > LABELS.planetCandidateProximity`、且没有被搜索淡化（`dimTarget === 1`）时输出；`baseOpacity: iconOpacityFor(proximity)`。
    - 优先级：悬停的取 `LABELS.hoverPriority`；否则 `折算热度 × LABELS.heatWeight − 到画面中心的像素距离`（星团的折算热度是各星球之和，星球取自己的，都在 `setData` 时按 `now` 算好存在节点上）。悬停的标注 `forced = highlight = true`。
- `GalaxyView.vue`：
  - 画布后面加 `<div ref="labelHostRef" class="pointer-events-none absolute inset-0 z-10">`，挂载时交给 `scene.attachLabels(...)`；`rebuild()` 末尾 `scene.labels.sync(scene.labelItems())`，并调 `scene.setFocus(uiStore.focusedCategoryId)`（聚焦状态的监听里也调）。
  - **网站改名后标注要换名字**：`structureKey` 里网站那一段加上名字（现在改名不触发重建，场景里存的还是旧名字，有了标注就会直接显示出来）；分类名本来就在 key 里。
  - **标注等同它的目标**：
    - 悬停：`onHover(key)` → 没有指针按着时 `setHover(key 对应的目标或 null)`（提示、光标、悬停锁定都与直接悬停目标一致）。
    - 按下：`onPointerDown(event, key)` → 走与画布同一个按下处理，只是「按下时点中的目标」换成标注的目标（`pressed` 记它的 `pick` 与它当前的屏幕位置；编辑模式下按住星球标注同样进入拖星球）。于是不移动就松开 = 单击（星球：打开网站 / 编辑对话框；星团：聚焦），移动越过阈值 = 环绕 / 平移 / 拖星球，右键 = 该目标的菜单，全部沿用现有判定。图层自己不挂 `click`；节点的 `contextmenu` 只拦掉浏览器自己的菜单。
  - 聚焦标牌：`uiStore.focusedCategoryId` 非空且 `clusterSummary` 有值时，在页眉下方左侧显示（`left-5 top-20 z-10`，最宽 `max-w-xs`；**编辑模式下提示条是居中的，标牌下移一行（`top-32`）**，任何宽度下两者都不重叠）——星团主色的圆点、名称、「N 颗星球」、各状态的数量（只列非零的，圆点颜色与文字沿用现有的 `STATUS_DOT`、`STATUS_TEXT`）。数据用 `computed`，依赖 `statusKey`、`structureKey` 与 `focusedCategoryId`，状态变化时跟着变；回到全景后消失。
- 样式：字体继承页面的 Inter 字体栈；字号 `LABELS.clusterFontPx`（12）、`LABELS.planetFontPx`（11）；字间距 `LABELS.letterSpacing`（0.08em）；浅色文字加深色投影（`text-shadow`），保证压在亮的东西上也能读；星球标注在星球正下方，带一小段引线（节点上方 1 像素宽的竖线，画在 `leaderPx` 的空隙里）；高亮（`data-highlight="true"`）时文字用 `var(--primary-400)`。标注节点用 Tailwind 类，动态值用内联样式。
- `settings.ts` 的 `LABELS` 增补：`anchorGapPx: 6`、`leaderPx: 10`、`obstaclePlanetPx: 14`、`clusterFontPx: 12`、`planetFontPx: 11`、`letterSpacing: '0.08em'`、`hoverPriority: 1000`、`heatWeight: 1e6`（各带一行注释，写明单位）。

- [ ] **Step 1: 实现** `LabelLayer`；`StarScene` 的标注帧输出与 `attachLabels` / `labelItems` / `clusterSummary` / `setFocus`；`GalaxyView.vue` 的挂载、事件转发与聚焦标牌。删掉旧的贴图星团名。
- [ ] **Step 2: 通过** — `npm test`、`npm run type-check`、`npm run build`。
- [ ] **Step 3: 浏览器检查**（`/dev/starmap`）
  - 全景（1280×800）：`[data-label^="cluster:"]` 共 20 个节点；不透明度 > 0.5 的大约 9–13 个（离线估算 11 个：设计创意、影音娱乐、学习教育、社交社区、新闻资讯、前端框架、阅读写作、电子商务、旅行出行、安全隐私、其他收藏——文字宽度是估的，以实际量到的为准），可见的两两不相交（在控制台比较它们的 `getBoundingClientRect()`）。镜头不动时这份名单不变。
  - 悬停一个星团（指针放在它的核心上）：它的标注可见、`data-highlight="true"`、名称颜色是 `rgb(99, 183, 116)`、在最上层（`elementFromPoint` 落在它上面）；指针从核心移到它的标注上，`debugState().hover` 仍是这个星团；在标注上按下并拖动 40 像素：镜头环绕、不聚焦。
  - 聚焦 开发工具 并等稳定：它的星球标注逐个淡入（离线估算 20 个里放得下 9 个左右），悬停其中一颗星球时它的标注一定出现、在最上层；聚焦期间没有其它星团的标注（不透明度趋近 0）。同时页眉下方左侧出现标牌「● 开发工具 / 20 颗星球 / 各状态数量」，与编辑模式提示条不重叠（进编辑模式后标牌下移一行）；回到全景后标牌消失。`?mock=small` 里那颗星球的名字在星球正下方：标注中心的 x 与 `debugState().planets[0].screen.x` 相差 < 2 像素，标注顶边 = 星球 y + 屏幕半径 + 10（误差 < 2 像素）。
  - **长名称**（Review Focus 5）：聚焦 开发工具 后，`[data-label="planet:20"]`（「仅用于开发预览的超长星球名称…」）是单行、带省略号（`scrollWidth > clientWidth`），宽度不超过 220 像素；没显示出来就按 `debugState()` 里它的屏幕位置把指针移过去，让它强制显示后再量。
  - 点击一个星球标注：打开对应网站；点击一个星团标注：聚焦该星团；编辑模式下点击星球标注：打开编辑对话框；右键点星球标注：弹出该星球的菜单。
  - **改名**：在控制台直接把 store 里某个网站的名字改掉（预览页没有后端，走不了编辑对话框）：它的标注换成新名字，别的标注位置不变。
  - **改窗口大小**（Review Focus 4）：把视口从 1280×800 改到 800×1000 再改回，星球标注仍贴着各自的星球（中心 x、顶边 y 的偏差都 < 2 像素），没有被裁掉或重叠到不可读；竖屏全景下可见的星团标注仍有 9–13 个左右。
  - `?mock=empty`：没有任何标注节点，没有标牌，无异常。

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/galaxy
git commit -m "星图阶段1：DOM 标注图层与聚焦标牌"
```

**修复轮（2026-12-10，控制者浏览器检查之后追加；与上面的正文同等效力）：**

- **滚轮缩放**：`wheel` 监听从画布挪到根元素（`rootRef`）上——指针停在标注节点上时滚轮事件不经过画布。`dblclick` 留在画布上：双击标注就是连点两次它的目标，不该触发「双击空白处飞回全景」。
- **合成层**：标注节点的 `will-change: transform, opacity` 只在节点可见期间加上，藏起来（`visibility: hidden`）时去掉——全景下 150 个星球标注节点都不显示，不必各占一个合成层。
- **编辑模式下的标牌**：`top-32` 改成 `top-36`（144 像素）。提示条约 440 像素宽以下会折成三行（底边约 140 像素），128 像素会压住它。
- **拾取规则**（改 Task 11 定的规则，设计文档 §5.6 已同步）。原因：星球命中半径固定有 16 像素的下限，而全景下星球只有约 4 像素、绕在离核心约 11 像素的地方，命中圈盖住了星团核心（20 像素）与轨道盘——实测全景下每个星团可点区域里平均只有约 11% 能点中星团（20 个里一半不到 15%），点星团几乎总是打开某个网站。改两处：
  - 星球命中半径 `max(radius × planetScale + planetPadPx, 下限)`，下限随所在星团的接近度 `p` 变化：`planetMinHitRadius(p) = planetMinFarPx + (planetMinPx − planetMinFarPx) × clamp(p, 0, 1)`，新增 `PICKING.planetMinFarPx: 8`。`PlanetScreen` 增加可选的 `minRadius`（`pickAt` 用它，缺省退回 `planetMinPx`）；`StarScene.screenPoints()` 给每颗星球填上它所在星团的值。
  - 星球与星团核心都命中时取离指针屏幕距离最近的；并列时星球优先；多个星球之间并列取离镜头近的。只有轨道盘命中（没有星球、也不在核心 20 像素内）时仍是星团。
  - 离线用真实的屏幕点算过（全景 1280×800，6 份快照）：星团可点区域里点中星团的平均比例从 11% 升到约 56%，最低的星团从 0% 升到约 17%；核心正中（±2 像素）从「几乎总是星球」变成「都是星团」。贴近时下限回到 16 像素、星球的命中圈也够不到核心的 20 像素，行为与原来一致。
  - 单测（`core/__tests__/picking.test.ts`）：`planetMinHitRadius` 在 0、0.5、1 三点的值与越界钳制；`pickAt` 里带 `minRadius` 的星球按它算；星球与核心都命中时近者胜（各写一例）、并列时星球优先；原有的「很小的星球也有 16 像素的可点半径」「星球优先于它所在的星团」两条仍然成立（后者是并列的情形）。
- **HUD 面板是标注的障碍**（审查的 Minor 1）：标牌、编辑模式提示、「回到全景」、图例都盖在标注上面又让指针事件穿过去，被盖住的标注看不见却还能悬停和点击。`core/labelLayout.ts` 增加矩形障碍 `RectObstacle { left, top, right, bottom }`，`placeLabels` 的 `obstacles` 同时接受圆与矩形（相切算相交；`forced` 的照旧不让），补单测。`StarScene.setLabelBlocks(rects)` 记下这些矩形，`updateLabels` 每帧把它们并进障碍；`GalaxyView.vue` 在聚焦状态、编辑模式、状态数量、结构变化之后（`flush: 'post'` 的监听 + `nextTick`）和 `ResizeObserver` 回调里量这四块的 `getBoundingClientRect()`，换算到画布坐标，不显示的不算，复用一组矩形对象传进去。每帧不读布局。
- **拖星球留抓取偏移**（审查的 Minor 2）：按下时记下「指针位置 − 目标屏幕位置」，拖星球时把指针的 NDC 减去这个偏移再交给 `dragPlanetTo`——星球保持在按下那一刻相对指针的位置，不会跳到指针下（从标注起拖时原来会跳 40 多像素）；落点仍按指针的屏幕位置找。
- **字体回调**（审查的 Minor 4）：只在 `document.fonts.status === 'loading'` 时挂 `document.fonts.ready` 回调。
- **手势进行中标注不接指针事件**（审查的 Minor 6）：标注宿主加 `group` 类，手势进行中带 `data-gesture="active"`（按下时置、`endGesture` 与取消全部指针时清）；节点的类里加 `group-data-[gesture=active]:pointer-events-none`。从标注起拖时光标与悬停都交给画布（`grabbing`），不会停在 `pointer` 上。
- 不在本轮改、记进台账留给整支分支终审：标注帧的纯计算抽到 `core/` 并补单测（审查的 Minor 3）；「按下标取池对象」三处重复（Minor 5）；`[baseline-browser-mapping]` 是依赖包自己的提示（Minor 7）。

---

### Task 14: 辉光、被照亮的星球、背景纵深、渲染暂停

**Files:**
- Create: `scene/effects.ts`、`scene/background.ts`、`core/` 里航线微粒的纯函数及其单测（文件名实现者定）
- Modify: `scene/StarScene.ts`、`settings.ts`（给 `RENDER`、`CAMERA` 补键）、`core/spherical.ts`、`core/__tests__/spherical.test.ts`、`frontend/src/components/galaxy/GalaxyView.vue`

**Interfaces:**
- Produces（`settings.ts`）：`RENDER` 是 Task 10 建立的一组，这里补上 `{ pixelRatioMax: 1.5, bloomStrength: 0.9, bloomRadius: 0.6, bloomThreshold: 0.55, ambientIntensity: 0.25, starLightIntensity: 2.2, atmosphereScale: 1.12, atmosphereOpacity: 0.35, haloScale: 2.4, haloOpacityScale: 0.4, dustCount: 400, dustRadius: 160, fogDensity: 0.0035 }`（`fogDensity` 就是现在 `FogExp2` 里那个魔数，单位 1 / 世界长度）；Task 10 的六个键（`homeStarColor`、`homeStarHaloScale`、`homeStarHaloOpacity`、`routeBaseOpacity`、`routeHeatOpacity`、`coreDropScale`）保持不动。`RENDER` 另加 `homeStarFocusScale: 0.5`（聚焦时主星球体颜色与光晕不透明度乘上的倍数，1 = 不变），`CAMERA` 加 `focusOffsetDeg: 15`（聚焦时镜头方向从「沿航线」向上升起的角度，度）。
- Produces（`core/spherical.ts`）：`offsetDirection(direction: Vec3, angleRad: number): Vec3`——把单位向量 `direction` 在「经过它和 +Y 的那个大圆」上朝 +Y 转 `angleRad`：`up′ = (0, 1, 0) − direction × (direction · (0, 1, 0))`，`|up′|` 大于 `1e-6` 时返回 `direction × cos + (up′ ÷ |up′|) × sin`；`direction` 竖直时（`|up′|` 很小）改用 `(1, 0, 0)` 代替 `up′ ÷ |up′|`。结果仍是单位向量，入参不被修改。
- Produces（`scene/effects.ts`）：`createPostProcessing(renderer, scene, camera, width, height)` 返回 `{ render(): void; setSize(width, height): void; dispose(): void }`——`EffectComposer` + `RenderPass` + `UnrealBloomPass`（半分辨率）+ `OutputPass`；`renderer.toneMapping = ACESFilmicToneMapping`。
- Produces（`scene/background.ts`）：`createBackground(scene: THREE.Scene)` 返回 `{ update(time: number): void; dispose(): void }`——三层星空（半径 `RENDER.starLayerRadii = [520, 1000, 1800]`——镜头离星图中心最远约 `overviewDistance × maxDistanceFactor + mapRadius × targetLimit`，默认数据下约 490，最近一层要放在镜头够不着的地方，否则镜头穿过去之后朝星图看的那一侧就没有近层星星了；每层的点数、点大小、不透明度、转速都是 `RENDER` 里按层排列的数组，大小和不透明度逐层递减，各自以不同慢速绕 Y 轴旋转）、8 团远处的星云精灵（叠加混合，不透明度 0.06–0.12）、`dustCount` 个在半径 `dustRadius` 内缓慢漂移的尘埃点。**背景的材质一律 `fog: false`**：雾按深度的平方衰减，镜头在全景时半径 520 的那一层平均只剩约 6%，1000 与 1800 的两层接近 0，开着雾等于白做。
- `StarScene` 的变化：
  - 光照：原点的点光源（暖白，`starLightIntensity`，`decay = 0`，避免远近星团亮度悬殊）加 `ambientIntensity` 的环境光；星球朝向星图中心的一面亮。
  - 每颗星球加一个大气边缘光：放大到 `atmosphereScale` 的背面网格，菲涅尔着色，颜色取状态色，不透明度 `atmosphereOpacity`。
  - 星球光晕精灵的边长改成 `LAYOUT.planetRadius × RENDER.haloScale`（现在是 `PLANET_RADIUS × 4.6` 的魔数），不透明度乘 `haloOpacityScale`；星团核心的大光晕降到 0.25。
  - 航线微粒（设计文档 §5.1）：所有可见航线的微粒放在一个共享的 `THREE.Points` 里，每条航线 6 个，沿「主星 → 星团」方向移动，循环往复；速度和亮度随该星团的热度占比升高，没有热度的星团只有极暗的微粒。
  - `renderPaused(paused: boolean)`；`resize` 同步后期处理的尺寸，并在每次 `resize` 里按 `Math.min(window.devicePixelRatio, RENDER.pixelRatioMax)` 重新设置像素比（`EffectComposer` 创建时读渲染器的像素比，尺寸按 CSS 像素传给它；像素比变了要先 `renderer.setPixelRatio` 再 `composer.setSize`）；像素比上限 `pixelRatioMax`。
  - 聚焦时主星在星团正后方（镜头、星团核心、主星共线），加了辉光后光晕会压过星球和标注——设计文档 §10 的风险，对策两样都做。其一，`focusView` 的镜头方向从 `placement.direction` 改为 `offsetDirection(placement.direction, CAMERA.focusOffsetDeg)`（镜头向上升起），再 `clampPolar`；距离公式不变。**轨道盘半径的拾取封顶要跟着改**（`screenPoints()`）：封顶 = `orbitRadius × cos(θ) × pixelsPerUnit(focusDistance − orbitRadius × sin(θ))`，θ = `CAMERA.focusOffsetDeg` 换成弧度。镜头从轨道面上升起 θ 之后盘的近端一侧重一些——离线算过，1280×800 聚焦 20 颗星球的星团时真实半径 242.7 像素，旧封顶 235.4 像素，盘的近端会有约 7 像素点不中；新公式的误差不到 1 像素，θ = 0 时就是旧公式。偏转的用处有限：主星在星团背后 20–80 个单位处，离线算过，转 15° 后主星在屏幕上只偏离星团中心 5°–10°（1280 × 800 下约 80–170 像素；轨道盘的边缘在 16°、约 290 像素处），仍在轨道盘内——星团越靠近主星，视差越小。所以主要靠其二。其二，主星调光并入 Task 13 的 `setFocus(categoryId)`（不再单独暴露 `setFocusDim`）：参数非空时主星球体的颜色和光晕的不透明度向「原值 × `RENDER.homeStarFocusScale`」平滑过渡，为 `null` 时回到原值。`GalaxyView.vue` 已经在重建之后和聚焦状态变化时调它，不用再接线。
  - `debugState()` 增加 `pixelRatio`、`frames`（已渲染帧数）、`frameMs`（上一帧渲染耗时）。
- `GalaxyView.vue`：`document` 的 `visibilitychange` 已经有监听（`onVisibilityChange`，隐藏时取消所有指针），在它里面补上渲染暂停——隐藏时再 `scene.renderPaused(true)`；恢复时先把 `lastTime` 重置为 `performance.now()`（隐藏期间 rAF 的时间戳不连续，不重置的话下一帧的 `dt` 会被钳到 0.1 秒）再 `scene.renderPaused(false)`。`renderPaused` 为真时 `StarScene.update` 不做每帧更新也不渲染。

- [ ] **Step 1: 写失败的测试**（追加到 `spherical.test.ts`）：`offsetDirection(vec3(1, 0, 0), 15°)` 的各分量 ≈ `(cos 15°, sin 15°, 0)`；任意方向转任意角度后长度仍为 1；`vec3(0, -1, 0)` 竖直向下时结果 ≈ `(sin 15°, -cos 15°, 0)`；角度为 0 时返回原方向。确认失败后实现。
- [ ] **Step 2: 实现 `effects.ts`、`background.ts` 以及 `StarScene` 的光照、大气、光晕、暂停、像素比、聚焦偏转与主星调光**
- [ ] **Step 3: 通过** — `npm test`、`npm run type-check`、`npm run build`。
- [ ] **Step 4: 浏览器检查**（`/dev/starmap`）
  - 截图对比 Task 13 的截图：主星、星团核心、航线有辉光；星球有明暗面和边缘光；背景有视差星空、星云和尘埃。控制台无异常（着色器编译错误会出现在这里）。
  - 聚焦一个星团并等飞行结束：`rig.current()` 对应的镜头位置 ≈ `position + offsetDirection(direction, 15°) × distance`（误差 < 0.5），`target` 仍等于 `position`。截图里主星的光晕没有压住星球和标注；压住了就调小 `homeStarFocusScale`（必要时加大 `focusOffsetDeg`），调到可读为止，并把最终值写回 `settings.ts` 的注释。
  - 航线：热度高的那几条航线上能看到朝星团方向移动的亮点；热度为零的航线几乎看不见亮点。
  - 把浏览器像素比模拟为 3：`debugState().pixelRatio` 为 1.5，画面不模糊（Review Focus 4）。
  - 在控制台把 `document.visibilityState` 改成 `hidden` 并派发 `visibilitychange`，等 1 秒：`frames` 不再增加；改回 `visible` 并再次派发：`frames` 恢复增加，镜头没有跳变。
  - 记录 `frameMs` 的 60 帧平均值，写进最终汇报（无头浏览器可能用软件渲染，只记录不作门槛）。

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/galaxy
git commit -m "星图阶段1：辉光、被主星照亮的星球、航线微粒、背景纵深与渲染暂停"
```

**修复轮（2026-12-11，控制者浏览器检查与审查之后追加；与上面的正文同等效力）：**

- **辉光门槛与星团核心**（审查的 Important：计划给的门槛 0.55 过不了 Step 4 的「星团核心有辉光」。`UnrealBloomPass` 的高通按线性亮度算，8 种主色里 4 种的核心线性亮度只有 0.34–0.36，乘自发光 1.15–1.4 也过不了 0.55。下面的取值是控制者在页面里逐项换着看过的）：
  - `RENDER.bloomThreshold` 0.55 → **0.4**。
  - 星团核心的自发光从 `1.15 + sin × 0.25` 改成 **`1.3 + sin × 0.1`**（范围 1.2–1.4）：最暗的主色 0.34 × 1.2 = 0.41，任何相位都过门槛。
  - 聚焦时该星团的核心调光（新设置 `RENDER.coreFocusScale: 0.6`）：自发光再乘 `1 − (1 − coreFocusScale) × cluster.proximity`。核心在全景里晕开，贴近之后是一块平的圆盘——否则聚焦画面正中是一团刺眼的亮光，把它旁边的星球和标注压住（与主星的 `homeStarFocusScale` 是同一个办法）。`proximity` 每帧已经按镜头平滑过，直接用。
  - 星空第一层的不透明度 0.5 → **0.38**（第二、三层 0.35、0.22 不动）：白星点 × 0.5 会过 0.4 的门槛，几千颗一起晕开。
  - 最热航线上微粒的亮度上限 `routeParticleBrightnessMax` 1 → **1.4**：冷色主色 × 1.4 = 0.48，过门槛。
  - 航线本身不晕开：它的不透明度最高 0.38，线性亮度不到 0.25；要过门槛得画到约 0.7，线太亮。航线的光感由微粒和核心承担。
  - **发光体不吃雾**（修复轮进行中实现者指出：上面的算术没算雾。`FogExp2` 让整块颜色连同自发光向雾色过渡，全景下镜头到星图中心约 236，只剩 50.5%，冷色核心只有约 0.22，照样过不了门槛）：星团核心与航线微粒的材质改成 `fog: false`，与主星一致（主星本来就是）。雾密度不动，亮度也不再乘 2（贴近时会过亮）。星球、航线、光晕精灵照旧吃雾。
  - 新增的设置项都进 `RENDER`，注释写清为什么。
- **灰色星球的夜面保底**（控制者发现）：聚焦时镜头在星团外侧回望主星，看到的是星球的夜面；全景里靠近镜头这一侧的星团也一样。夜面只剩环境光（0.25）乘反照率，「未检测」与「不可连接」两种状态原先靠 1.15 的环境光加 1.7 的平行光才看得出是个圆盘，换成主星点光源之后在真实截图里是一个个黑点（新装的用户全部星球都是「未检测」）。设计文档 §5.10 写的是「改由自发光 + 辉光产生光感」，夜面的保底交给自发光：`statusVisual` 里「未检测」改成 `emissive: 0x93a6c8, emissiveIntensity: 0.4`，「不可连接」改成 `emissive: 0x4b5563, emissiveIntensity: 0.9`（自发光取状态色本身）。这两种状态的夜面不晕开（「未检测」朝阳一面线性亮度约 0.39，低于门槛 0.4）。注释写明原因。
- **大气边缘光的公式**（控制者补钉第 10 条的公式写错了，实现者的顾虑 2 属实）：背面网格露出的是轮廓外 0–12% 的一圈，`pow(1 − |n·v|, 幂)` 在贴着轮廓处最暗（0.17）、到外缘最亮（1.0）然后突然截断——是一圈带暗缝的硬边描边。改成 **`pow(|n·v|, 幂)`**：贴着轮廓最亮、向外渐隐到 0；`atmospherePower` 3 → **1.5**，`atmosphereOpacity` 0.35 → **0.8**。`scene/atmosphere.ts` 与 `settings.ts` 的注释同步（「幂越大，亮圈越贴着轮廓」仍然成立）。
- **背景的尺度跟镜头走**（实现者的顾虑 4）：镜头离星图中心最远约 `overviewDistance × maxDistanceFactor + mapRadius × targetLimit`，默认数据下约 490；分类到 30 个以上就超过 520，镜头会穿进最近一层星空。改法：`core/backgroundScale.ts` 的纯函数 `backgroundScaleFor(cameraReach, nearestLayerRadius, margin)`——`cameraReach × margin` 不超过最近一层的半径时返回 1，否则返回比值；补单测。`scene/background.ts` 里的对象都挂在一个 `THREE.Group` 下，`createBackground` 的返回值加 `setCameraReach(reach)`（缩放量没变时不重复写）。`StarScene` 在 `setData` 末尾和 `resize` 里调 `this.background.setCameraReach(this.cameraReach())`，`cameraReach()` 就是上面那个式子。新设置 `RENDER.backgroundReachMargin: 1.2`。
  - **远裁剪面跟背景按同一个倍数放大**（修复轮进行中实现者指出：补钉里「远裁剪面 4000 够用」是背景不放大时的前提。竖屏 400 × 860、默认数据下镜头够得到的距离约 889，背景放大 2.05 倍，最远一层星空在镜头退到最远时离镜头 4580，会被裁掉）：新设置 `CAMERA.far: 4000`；背景缩放量变化时同时做三件事——`background.setCameraReach(reach)`、`camera.far = CAMERA.far × 缩放量`、`camera.updateProjectionMatrix()`；缩放量没变时三件都不做。
- **航线微粒用圆形软点**（打磨）：`scene/assets.ts` 加一张确定性生成的圆点贴图（画布上的径向渐变，不用随机数，登记释放）；`RouteParticles` 的材质用它（`map` + `transparent`，仍是叠加混合、不写深度、顶点颜色）。贴图在构造时建一次，`setRoutes` 重建材质时沿用，`dispose` 时释放。星点与尘埃不动。
- **审查的 Minor，一并改**：星云的长宽比下限 0.55 与暗角起点 0.6 进 `RENDER`（`nebulaAspectMin`、`nebulaVignetteStart`）；三层星空按层排列的五个数组（半径、点数、大小、不透明度、转速）长度不一致时在 `createBackground` 开头抛错（少写一个值会静默少一层星星）；`starLayerSizes` 改名 `starLayerSizesPx`；`starLightColor` 直接取 `homeStarColor` 的值（现在是同一个字面量写两遍）；渲染器的 `antialias: true` 改成 `false`（画面不再直接画到屏幕，留着只多占一份多重采样的帧缓冲）。
- **不在本轮改、留给整支分支终审**：点大小是画布像素、不乘像素比；大气不吃雾、不随搜索淡化；`PLANET_RADIUS` 与 `LAYOUT.planetRadius` 是两个值相同的常量；场景层接线（像素比同步、暂停、调光、封顶）的冒烟测试要不要留一个精简版进仓库。

---

### Task 15: 阶段 1 收尾

**Files:**
- Modify: `README.md`（接口列表补 `POST /api/websites/{id}/visit - 上报一次访问，更新热度`）

- [ ] **Step 1: 全量回归** — `cd frontend && npm test && npm run type-check && npm run build` 全部通过；`! grep -rl "仅用于开发预览" dist` 通过。
- [ ] **Step 2: 设计文档 §7 的浏览器场景逐条走一遍**（`/dev/starmap`）：第 1、2、6、8 条，加上 Task 8–14 各自的检查项。第 3 条的热度迁移、第 4、5 条属于后续阶段，跳过并写明。
- [ ] **Step 3: 真实数据联调** — 用 Task 2 Step 2 的环境变量和 `starmap_dev.sqlite3` 起后端，`npm run dev`，浏览器登录 `http://localhost:3000/login`（`starmap_test / starmap_test_pw`）。预期：真实数据（1 个分类、1 个网站）正常显示为星图；滚轮拉近后星球名出现；点击 GitHub 星球打开新标签页，`curl -s $BASE/websites/` 里它的热度比点击前大 1。
- [ ] **Step 4: 清理** — 停掉后端和开发服务器，删除 `db_data/starmap_*.sqlite3*`。
- [ ] **Step 5: Commit**

```bash
git add README.md frontend/src/components/galaxy
git commit -m "星图阶段1：收尾与回归"
```

- [ ] **Step 6: 向用户汇报**，内容包括：已完成的内容；未验证或跳过的项；`frameMs` 的实测值；怎么试——`git switch feat/star-map` 后按平时的方式启动，或 `cd frontend && npm run dev` 打开 `/dev/starmap`；下一步是等用户试手感，再写阶段 2–5 的计划。
