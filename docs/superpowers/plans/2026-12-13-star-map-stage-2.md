# 三维星图 · 阶段 2（快速定位）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 复用顶部搜索栏实现快速定位——输入即筛选出结果列表，回车或点击飞到该星球并用瞄准框锁定，再按回车打开。

**Architecture:** 匹配与排序是 `core/search.ts` 的纯函数（带单测）；筛选状态（哪些星球保持明亮、哪些星团变暗）是场景的一个新输入（扩展 `setDimmed` 的语义为「高亮集 + 幽灵值」）；定位是 `focusView` 的一次变体（聚焦视角、目标点向星球偏移）加一个每帧跟随星球的瞄准框 DOM 层；键盘与结果列表全部落在 `Header.vue`，经 `stores/ui.ts` 与场景解耦。

**Tech Stack:** Vue 3 + Pinia + TypeScript + vitest（node 环境，纯函数不碰 DOM）；three.js 只在场景接线处出现。

**Spec:** `docs/superpowers/specs/2026-12-08-star-map-design.md` 的 §5.8（快速定位）、§5.5（标注的「被锁定的星球」例外）、§5.7 第 252 行（记录时机：快速定位后再按回车打开）、§6（阶段 2 = 本计划）、§7 场景 4（验收）。

## Global Constraints

（来自设计文档 §2、§5、§7，原文照抄，每个任务的隐含要求。）

- 不换技术栈，不引入运行时新依赖。纯函数不依赖 three.js 和 DOM。
- 可调数值一律写在 `frontend/src/components/galaxy/settings.ts`；`core/` 目录不依赖 three.js / Vue / DOM；星团主色只有 `accents.ts` 一份；不在每帧的路径里新分配对象；注释与实现一致；注释与提交信息用中文。
- 搜索范围包含**被隐藏的星团**（§5.8）。定位到隐藏星团里的星球时，先让该星团恢复显示（与侧边栏点分类的处理一致——`toggleCategoryVisibility`，会记住这个设置），再飞过去。
- 记录时机（§5.7）：单击星球、右键菜单「打开网站」「打开备用链接」、**快速定位后再按回车打开**。定位本身不记热度。
- 「百度」「SearXNG」模式的行为完全不变（§5.8 快捷键一节）；`Header.vue` 的三个对话框、导出导入不动。
- 幽灵不透明度约 8%；筛选状态只改透明度目标，不改变任何轨道运动。
- 每阶段结束都要过：`cd frontend && npm run type-check && npm run build`；纯函数模块用 vitest 做单元测试（§7）。

## Review Focus

（规格里暗示了、但纯函数测试覆盖不到、最可能咬到使用者的五类输入。每行末尾给出钉住它的测试或检查，归入对应任务。）

1. **空查询与纯空白**：输入框清空或只有空格时必须恢复原状（幽灵恢复、瞄准框淡出、结果列表关闭），镜头停在原地不飞。→ Task 2 的 `matchTargets('', '  ')` 用例 + Task 7 浏览器检查①。
2. **被隐藏星团里的星球**：搜索必须能找到它；定位时先恢复显示再飞。→ Task 2 的 hidden-cluster 用例 + Task 7 浏览器检查⑥。
3. **目标公转中镜头跟着动**：锁定的星球还在飞行的终点之后继续公转，镜头每帧跟着目标点走；被锁定星球的公转冻结。→ Task 4 的每帧跟随实现 + Task 7 浏览器检查④。
4. **再按回车打开的是当前锁定的那一颗**（不是列表里高亮的那一颗，除非两者一致）：↑ ↓ 换高亮行时镜头飞向新星球，旧瞄准框淡出。→ Task 5 的键位语义 + Task 7 浏览器检查⑤。
5. **「百度」/「SearXNG」模式零回归**：外部模式的输入、回车、占位文案与现状一致，结果列表与快捷键只在「本地」模式生效。→ Task 5 的守卫 + Task 7 浏览器检查⑦。

---

背景（阶段 1 落地后的现状，实现者动手前先读这几处）：

- 搜索现状：`Header.vue` 的搜索框 `v-model` 写进 `websitesStore.searchQuery`（computed，`Header.vue:174-186`，「本地」模式才写）；`GalaxyView.vue:213-221` 的 `searchKeepIds()` 按**星球名**子串匹配；`scene.setDimmed(keepIds)` 把不匹配星球降到 **0.16**（`StarScene.ts:588-593`）。没有结果列表，回车无动作，星团名与网址不参与匹配，星团与航线不淡化。
- 标注：`LabelItem` = `{ key, kind: 'cluster'|'planet', text, detail?, accent? }`（`LabelLayer.ts:10-16`）；标注帧里有 `forced` / `highlight`（悬停目标用，`StarScene.updateLabels` 约 1480–1510 行）；星球的标注候选条件是 `cluster.proximity > LABELS.planetCandidateProximity && node.dimTarget === 1`（约 1499 行）。
- 镜头：`scene.focusView(categoryId)` 返回 `{ state: CameraState, clusterId }`，聚焦视角目标点是星团核心；`CameraState = { target, azimuth, polar, distance }`。星球的屏幕位置可从 `scene.screenPoints().planets` 取（带 `clusterId`），世界位置可从 `scene.debugState().planets[].screen` 取。
- 星球冻结机制已有：`hoverScale` 平滑到 0（`StarScene.ts:755-765`），悬停锁定就是用它。
- 侧边栏恢复显示的既有路径：`websitesStore.toggleCategoryVisibility(categoryId)`（`stores/websites.ts:110-118`），状态存 `hiddenCategories` 并写 localStorage；`structureKey` 不含 visibility，恢复显示不会触发场景重建，但隐藏分类只占位、组 `visible` 翻转即生效——`setData` 每次按 `category.visible` 建组（`StarScene.ts:约 415`），恢复显示后**下一次重建**之前场景里的组还是不可见的。所以定位到隐藏星团时要在恢复显示后**立刻触发一次重建**（Task 6 的接线）。
- `stores/ui.ts` 现有字段：`isSidebarCollapsed`、`isEditMode`、`focusedCategoryId`、`addCategoryRequest`。
- 热度排序：`core/heat.ts` 的 `decayHeat(heat, heatAt, now)`；`SceneWebsite.heat/heatAt` 已在场景数据里。
- 设置：`settings.ts` 已有 `PICKING`、`LABELS`、`CAMERA`、`RENDER`、`DILATION` 等分组。

## File Structure

```
frontend/src/components/galaxy/core/search.ts            新建：匹配与排序的纯函数
frontend/src/components/galaxy/core/__tests__/search.test.ts
frontend/src/components/galaxy/scene/Reticle.ts          新建：瞄准框 DOM 图层（结构与 LabelLayer 同构）
frontend/src/components/galaxy/scene/StarScene.ts        改：筛选状态（ghost 集）、定位视角 focusPlanet、每帧瞄准框数据、星球标注 forced
frontend/src/components/galaxy/GalaxyView.vue            改：筛选/定位/清除的编排接线
frontend/src/components/galaxy/settings.ts               改：SEARCH、RETICLE、GHOST 数值
frontend/src/stores/ui.ts                                改：锁定星球与搜索高亮行
frontend/src/components/layout/Header.vue                改：结果列表、键盘处理、快捷键
frontend/src/views/Home.vue                              不动
frontend/src/components/galaxy/dev/                      不动（预览页沿用现有逻辑自动获得新能力）
```

---

### Task 1: 搜索匹配纯函数（core/search.ts）

**Files:**
- Create: `frontend/src/components/galaxy/core/search.ts`
- Test: `frontend/src/components/galaxy/core/__tests__/search.test.ts`

**Interfaces:**
- Consumes: `decayHeat` from `./heat`（折算热度用于同分排序）。
- Produces:
  - `type SearchTarget = { kind: 'planet'; id: number; name: string; url: string; clusterId: number; clusterName: string; heat: number; heatAt: number | null; hiddenCluster: boolean } | { kind: 'cluster'; id: number; name: string; planetCount: number; heat: number; hiddenCluster: boolean }`
  - `type SearchResult = { target: SearchTarget; label: string; sublabel: string; score: number; matchKind: 'namePrefix' | 'nameIncludes' | 'urlIncludes' | 'cluster' }`
  - `matchTargets(query: string, planets: SearchTarget[], clusters: SearchTarget[], now: number): SearchResult[]`
    - 星球匹配范围：星球名、网址（`new URL(url).host` 与路径；解析失败时退化用整个字符串）；星团匹配范围：星团名（产生 `kind: 'cluster'` 的一行）。
    - 排序：星球名以关键词**开头**的最前（`namePrefix`），其次名称**包含**（`nameIncludes`）、再次网址包含（`urlIncludes`）；同分按折算热度降序（`decayHeat`），再同分按名称字典序升序；星团行排在星球行**之后**、同 `matchKind` 内部同规则。`query` 先 `trim().toLowerCase()`；空查询返回 `[]`。
    - 返回行数不做限制（列表层负责截到 8 行）。
  - `highlightParts(label: string, query: string): Array<{ text: string; hit: boolean }>`——把 label 按查询词切成片段（`hit` 为命中的那段；大小写不敏感，只在首次出现处切一刀；没命中返回单个 `hit: false` 片段）。列表层用它渲染高亮。

- [ ] **Step 1: 写失败测试** `search.test.ts`。用例（全部给定输入输出，不 mock）：
  1. 空查询与纯空白返回 `[]`；
  2. 星球名以关键词开头排最前（`git` → GitHub 在 GitLab 前）；
  3. 名称包含次之、网址包含再次之（构造 `b` 命中 B 站的名字包含、C 站只在网址包含）；
  4. 同分按折算热度降序（两条 `nameIncludes`，一条 `heat` 更高且更近）；
  5. 星团名匹配产生 `kind: 'cluster'` 行且排在星球行之后；
  6. 网址取主机名与路径匹配（`https://example.com/a/b?q=1` 里 `a/b` 命中、query 串不参与）；
  7. 大小写不敏感（`GITHUB` 命中 `GitHub`）；
  8. `highlightParts('GitHub', 'hub')` → `[{ text: 'Git', hit: false }, { text: 'Hub', hit: true }]`（命中段保留原文大小写——2026-12-13 控制者更正，原写的 `hub` 是措辞错误）；没命中时单片段。
- [ ] **Step 2: 跑测试确认失败**：`cd frontend && npm test -- src/components/galaxy/core/__tests__/search.test.ts`，预期 FAIL（模块不存在）。
- [ ] **Step 3: 实现** `core/search.ts`（纯函数，不依赖 three.js / Vue / DOM；数值不新增——排序权重用「先按 matchKind 分组」表达，不用魔数）。
- [ ] **Step 4: 跑测试确认通过**；再跑整套 `npm test`。
- [ ] **Step 5: 提交** `git commit -m "星图阶段2：搜索匹配纯函数（名字前缀/包含/网址/星团，热度排序）"`

### Task 2: 筛选状态的场景输入（StarScene.setDimmed 扩展）

**Files:**
- Modify: `frontend/src/components/galaxy/settings.ts`（`GHOST` 组）
- Modify: `frontend/src/components/galaxy/scene/StarScene.ts`
- Test: 无新文件（行为在 Task 7 浏览器验；这里的改动保持既有单测全绿）

**Interfaces:**
- Consumes: Task 1 的 `SearchResult`（由 GalaxyView 转成 id 集合传入）。
- Produces:
  - `settings.ts` 新组 `GHOST = { planetOpacity: 0.08 }`（替代现在的字面量 0.16 的位置——现有 `setDimmed` 里的 0.16 一并改为读这个组；设计文档的「约 8%」以它为准）。
  - `StarScene.setDimmed(keepIds: ReadonlySet<number> | null, ghostClusterIds?: ReadonlySet<number>)`——第二参为空/缺省时行为与现在完全一致（只淡化星球）；给了 `ghostClusterIds` 时，这些星团的**核心、轨道线、星云精灵、航线微粒的可见性目标**乘上 `GHOST.planetOpacity`（实现：`ClusterNode` 增加 `ghost` 布尔与一个平滑的 `ghostLevel`（0→1），每帧把核心材质 `emissiveIntensity`、轨道线与星云不透明度按 `(1 - ghostLevel × (1 - GHOST.planetOpacity))` 缩放；航线微粒那边用现有的每条航线热度占比路径再加一个乘子）。非 ghost 星团不受影响。
  - `StarScene.setSearchHighlight(planetIds: ReadonlySet<number> | null): void`——记录筛选集。`updateLabels` 里星球标注的候选条件放宽：`node.dimTarget === 1` **或** `searchHighlight.has(node.id)` 时成为候选，且这种标注 `forced = true`（同悬停例外，一定显示、画在最上层）。
- 星球的淡化仍走 `dimTarget`（keep 集是 Task 6 传来的「星球 id ∪ 星团行 id」；ghost 星团里 keep 集为空即全部星球都暗）。

- [ ] **Step 1: 实现上面三个改动**（`ClusterNode.ghost` 初值 false、`ghostLevel` 平滑系数 0.12 与星球淡化一致；`setDimmed` 第二参缺省时 `ghostClusterIds` 为 null）。
- [ ] **Step 2: 跑整套 `npm test` + `npm run type-check`**，预期全绿（现有没有用第二参的调用行为不变）。
- [ ] **Step 3: 提交** `git commit -m "星图阶段2：筛选状态——星团幽灵化与搜索高亮的强制标注"`

### Task 3: 瞄准框图层（scene/Reticle.ts）

**Files:**
- Create: `frontend/src/components/galaxy/scene/Reticle.ts`
- Modify: `frontend/src/components/galaxy/settings.ts`（`RETICLE` 组）
- Modify: `frontend/src/components/galaxy/scene/StarScene.ts`（挂载与每帧数据）、`GalaxyView.vue`（挂载点）

**Interfaces:**
- Consumes: 无（独立 DOM 层）。
- Produces:
  - `settings.ts` 新组：`RETICLE = { sizePx: 44, cornerLenPx: 12, cornerGapPx: 8, strokeWidthPx: 2, enterSeconds: 0.35, fadeSeconds: 0.25, color: '#63b774', labelFontPx: 12, sublabelFontPx: 11 }`（颜色用品牌绿 `--primary-400` 的值）。
  - `createReticle(container: HTMLElement): Reticle`，其中：
    - `reticle.show(name: string, host: string): void`——出现（四个角括号 + 右侧两行文字：星球名与主机名），带从 `sizePx × 2.2` 收拢到 `sizePx` 的入场动画（CSS transform，时长 `enterSeconds`）。
    - `reticle.retarget(x: number, y: number, radiusPx: number): void`——每帧调用；瞄准框中心跟随 (x, y)，角括号的分布半径取 `max(radiusPx × 1.25 + 4, sizePx / 2)`（与星球可点半径同一公式，保证框住可点范围）。
    - `reticle.hide(): void`——淡出（`fadeSeconds`）后 DOM `display: none`。
    - `reticle.dispose(): void`——摘 DOM。
  - DOM 结构：一个绝对定位容器（`pointer-events: none`，`z-index` 高于标注图层），内部四个角括号用 CSS border 画（四个 span，各自两条边），文字一行名、一行主机。不注册任何鼠标监听。
  - `StarScene` 增加 `reticle: Reticle | null` 与 `attachReticle(container)`（同 `attachLabels` 的模式）；`update()` 里当 `this.lockedPlanetId !== null` 时（见 Task 4）每帧投影该星球的世界坐标调 `retarget`，`hide` 由 GalaxyView 通过 `setLockedPlanet(null)` 触发。

- [ ] **Step 1: 实现 `Reticle.ts`**（DOM 由 JS 创建，样式内联或小段 CSS；中文注释；`dispose` 摘除全部节点）。
- [ ] **Step 2: 实现 settings 组与 StarScene/GalaxyView 的挂载点**（GalaxyView 在 `attachLabels` 的旁边 `attachReticle(labelHostRef)`；本任务先不接锁定数据——`lockedPlanetId` 恒 null，瞄准框不出现）。
- [ ] **Step 3: 跑 `npm test`、`npm run type-check`、`npm run build`**，预期全绿；`grep -c "Reticle" dist`（构建产物含该模块但行为不触发）。
- [ ] **Step 4: 提交** `git commit -m "星图阶段2：瞄准框图层（角括号 + 名字与主机，跟随与入场动画）"`

### Task 4: 定位视角与锁定（focusPlanet + 每帧跟随）

**Files:**
- Modify: `frontend/src/components/galaxy/scene/StarScene.ts`
- Modify: `frontend/src/components/galaxy/settings.ts`（`CAMERA.lockedTargetOffset = 0.6`）

**Interfaces:**
- Consumes: Task 3 的 `Reticle`；现有 `focusView`、`smoothToward`、`hoverScale` 冻结机制。
- Produces:
  - `StarScene.setLockedPlanet(planetId: number | null, clusterId: number | null): void`——记录锁定对（星球必须存在于场景；不存在时整对置 null）。
  - `StarScene.focusPlanetView(planetId: number): CameraState`——定位视角：取该星球所在星团的 `focusView(clusterId).state` 为基底，**目标点向星球偏移**：`target = clusterCenter + (planetWorld - clusterCenter) × CAMERA.lockedTargetOffset`（§5.3 第 166 行「目标点向被锁定的星球偏移 60%」）。星球此刻的世界坐标用节点当前位置（含公转相位）。星球不在场景里时返回 `focusView(null).state`。
  - `update()` 每帧：
    1. 锁定星球的公转冻结——在星球循环里 `if (node.id === this.lockedPlanetId) node.hoverScale = smoothToward(node.hoverScale, 0, …)`（复用悬停锁定的通道，指针悬停与锁定不冲突：两者取或）。
    2. 镜头跟随——`animate`（GalaxyView）在锁定存在时每帧调 `rig.orbit`/`jumpTo` 不合适；改为 `StarScene` 暴露 `lockedPlanetScreenPoint(): { x, y } | null`（复用投影），GalaxyView 的 `animate` 里在 `rig.update` 之前把 `rig.goal().target` 改写为偏移后的星球位置（`jumpTo` 一次性的不行，要每帧改目标点：给 `CameraRig` 增加 `retarget(x, y, z)`——只改目标点、不碰方位角/极角/距离、不取消飞行）。飞行结束后的每一帧，锁定星球继续公转、镜头目标点跟着它走（聚焦距离不变）。
    3. 瞄准框——`this.reticle` 存在且锁定时每帧 `retarget(屏幕x, 屏幕y, 星球屏幕半径)`（半径来自投影时的 worldRadius）。
  - `CameraRig.retarget(x: number, y: number, z: number): void`——`this.want.target = { x, y, z }`；`current` 经平滑跟上（现有机制）。飞行中调用时也只改 `want.target`（飞行终点随动）。

- [ ] **Step 1: 实现 `CameraRig.retarget` + `core/__tests__/cameraRig.test.ts` 两条用例**：retarget 只改 target 且 current 平滑跟上；飞行中 retarget 改变飞行终点的 target。先写测试（RED）再实现（GREEN），跑 `npm test -- src/components/galaxy/core/__tests__/cameraRig.test.ts`。
- [ ] **Step 2: 实现 `setLockedPlanet` / `focusPlanetView` / `update()` 的冻结与瞄准框数据 / GalaxyView 的每帧 retarget 接线**（本任务先不接 UI 触发——锁定对恒 null 时不进这条路）。
- [ ] **Step 3: 跑整套 `npm test`、`npm run type-check`**。
- [ ] **Step 4: 提交** `git commit -m "星图阶段2：定位视角（目标点向锁定星球偏移 60%）、公转冻结与瞄准框每帧跟随"`

### Task 5: 结果列表与键盘（Header.vue + stores/ui.ts）

**Files:**
- Modify: `frontend/src/stores/ui.ts`
- Modify: `frontend/src/components/layout/Header.vue`
- Modify: `frontend/src/components/galaxy/settings.ts`（`SEARCH = { maxRows: 8, debounceMs: 120 }`）

**Interfaces:**
- Consumes: Task 1 的 `matchTargets` / `highlightParts`；Task 2/3/4 的场景接口（由 Task 6 的桥接函数提供，Header 只碰 store）。
- Produces（`stores/ui.ts` 新增）：
  - `lockedPlanet = ref<{ planetId: number; clusterId: number; name: string; host: string } | null>(null)` 与 `setLockedPlanet(entry | null)`；
  - `searchActiveRow = ref(0)`（结果列表的高亮行下标）；
  - `focusSearchRequest = ref(0)`（Header 内部的快捷键把焦点给搜索框——挂在 Header 自己的 window 监听里，不需要进 store；此字段仅为「外部触发聚焦」预留，本阶段可不加，见 Step 1 的取舍说明）。
- `Header.vue`（「本地」模式才启用全部新行为）：
  - 结果列表：搜索框下方绝对定位面板（与输入框同宽），`v-show="searchQuery && searchMode === 'local'"`；行内容 = Task 1 的状态圆点省略（复用 `websitesStore` 里该站点的 `connectionStatus` 上色）+ 高亮的名字（`highlightParts`）+ 右侧所属星团名；星团行用星团主色圆点 + 「星团」角标。最多渲染 `SEARCH.maxRows` 行，超出容器内滚动。↑ ↓ 移动 `searchActiveRow`（循环），默认 0。
  - 键盘（`@keydown` 挂在搜索 input 上 + window 快捷键监听）：
    - `Enter`：本地模式且有结果 → `uiStore.requestLocate(highlighted)`（见 Task 6 的 store 桥接）；若 `uiStore.lockedPlanet` 存在且等于高亮行 → `openWebsite`（`window.open` + `recordVisit`，与星球单击同一路径）。
    - `Escape`：清空 `websitesStore.searchQuery`、`searchActiveRow = 0`、`uiStore.setLockedPlanet(null)`（场景恢复由 Task 6 的监听完成；镜头停在原地）。
    - `Ctrl/Cmd+K` 或 `/`（window 级，输入框没聚焦时）：`searchInput.focus()`；`/` 仅在目标不是输入框/文本域时拦截。外部模式（百度/SearXNG）不拦 Enter、不显列表，行为与现状一致。
  - 结果行点击 = 同 `Enter`。
- [ ] **Step 1: 实现 store 字段与 Header 的列表/键盘**。取舍说明：不新增 `focusSearchRequest` store 字段（快捷键监听就在 Header 内部，聚焦自己即可；「外部触发聚焦」出现了再加）。
- [ ] **Step 2: 手动验证（实现者做）**：`npm run dev` 打开 `/`，输入 `git` 出列表；↑ ↓ 高亮移动；Enter 触发 `console.log('locate', id)` 临时桩（Task 6 会换成真动作）；百度模式输入不显列表。
- [ ] **Step 3: 跑 `npm test`、`npm run type-check`、`npm run build`**（列表交互无单测，逻辑在 .vue；纯函数已在 Task 1 测过）。
- [ ] **Step 4: 提交** `git commit -m "星图阶段2：结果列表与键盘（↑↓ 高亮、回车定位/打开、Esc 清除、Ctrl+K 与 / 聚焦）"`

### Task 6: 桥接编排（GalaxyView + store 动作）

**Files:**
- Modify: `frontend/src/stores/ui.ts`（`requestLocate` 动作）
- Modify: `frontend/src/components/galaxy/GalaxyView.vue`

**Interfaces:**
- Consumes: Task 1 的 `matchTargets`（GalaxyView 里把 `websitesStore` 的数据转成 `SearchTarget[]`——隐藏星团的星球照常进列表，`hiddenCluster: true`）；Task 2 的 `setDimmed(keepIds, ghostClusterIds)` 与 `setSearchHighlight`；Task 4 的 `setLockedPlanet` / `focusPlanetView`；现有 `rig.flyTo`。
- Produces（全部经 store 解耦，Header 不知道场景）：
  - `uiStore.requestLocate(result: SearchResult)`：
    1. 星球行：`hiddenCluster` 为真时先 `websitesStore.toggleCategoryVisibility(clusterId)`（恢复显示，会记住设置）并要求 GalaxyView 重建（`structureKey` 不含 visibility——在 `structureKey` 的分类段加入 `category.visible` 位，恢复显示会触发一次重建，这是本任务唯一对 structureKey 的修改，顺带修掉「恢复显示后场景组仍不可见」的隐患）；
    2. `uiStore.setLockedPlanet({ planetId, clusterId, name, host })`；
    3. 场景侧（GalaxyView 监听 `uiStore.lockedPlanet`）：`scene.setLockedPlanet(...)`；等重建 settle 后（`nextTick` + 重建完成的同一路径）`rig.flyTo(scene.focusPlanetView(planetId).state)`；`scene.setDimmed(keep, ghost)` / `setSearchHighlight(highlight)` 维持现状不重算。
    4. 星团行：等价于 `uiStore.focusCategory(clusterId)`（走现有监听，飞聚焦视角）；同时清掉 `lockedPlanet`（聚焦星团不锁星球）。
  - GalaxyView 新增两处监听：
    - `watch(() => uiStore.lockedPlanet, entry => { scene?.setLockedPlanet(entry?.planetId ?? null, entry?.clusterId ?? null); if (!entry) scene?.reticle?.hide() })`；
    - `watch(() => uiStore.searchActiveRow === 0 ? null : null, ...)` 不需要——镜头跟随已在 Task 4 的每帧路径里。
  - **筛选状态的唯一数据源**：GalaxyView 现有的 `searchKeepIds()` 改为 `searchFilterSets()`——用 `matchTargets` 的结果算出 `keepPlanetIds`（命中的星球 id）、`keepClusterIds`（命中星团的 id + 命中星球所在星团 id）、`ghostClusterIds`（全部显示着的星团 − keepClusterIds）；`watch(searchQuery)` 与 `rebuild()` 里三处调用点改为传 `(keepPlanetIds, ghostClusterIds)`，并同步调 `scene.setSearchHighlight(keepPlanetIds)`。空查询 → `(null, null)`，恢复原状。
- [ ] **Step 1: 实现 store 动作与 GalaxyView 编排**（含 structureKey 加 visibility 位；`SEARCH.debounceMs` 用在 `searchQuery` 的 watch 上——120ms 内连续输入只在停顿后重算筛选集）。
- [ ] **Step 2: 跑整套 `npm test`、`npm run type-check`、`npm run build`**。
- [ ] **Step 3: 提交** `git commit -m "星图阶段2：定位编排——隐藏星团恢复显示、镜头飞行、筛选集与幽灵化接线"`

### Task 7: 收尾与浏览器验收（控制者执行）

**Files:**
- Modify: `frontend/src/components/galaxy/settings.ts`（如有微调）
- Modify: `README.md`（若 §5.12 要求的接口列表已在上轮补过则不动；本阶段无后端改动）

**Interfaces:**
- Consumes: 前六个任务的全部产出。
- Produces: 通过 §7 场景 4 与本计划 Review Focus 的完整验收；三道质量门全绿。

- [ ] **Step 1: 三道质量门**：`cd frontend && npm test && npm run type-check && npm run build`；`grep -rl "仅用于开发预览" dist` 应无命中。
- [ ] **Step 2: 浏览器检查**（控制者，真实页面；开发服务器 + 真实库或临时库）：
  1. 清空与空白查询恢复原状、镜头不动；
  2. 输入 `git`：列表 ≤8 行、命中高亮、画面进入筛选状态（匹配星球明亮带名字、其余约 8%、无匹配星团的星团核心/轨道/航线变暗）；
  3. ↑ ↓ 高亮移动；
  4. 回车：镜头飞向目标星球（聚焦视角、目标点偏移）、瞄准框入场收拢并锁定、星球公转冻结、镜头每帧跟着它；搜索词与筛选保留；
  5. ↑ ↓ 换行：镜头飞向新星球、瞄准框换目标；高亮行 = 锁定星球时再按回车 → 新标签页打开 + 热度 +1（对照 `/api/websites/`）；
  6. 隐藏一个星团 → 搜它里面的星球 → 定位时星团恢复显示（侧边栏勾选恢复）；
  7. 「百度」模式：输入、回车行为与改动前一致，无列表、无快捷键拦截；
  8. Esc：列表关闭、幽灵恢复、瞄准框淡出、镜头停在原地；
  9. `Ctrl+K` 与 `/` 聚焦搜索框；鼠标点结果行等价回车；鼠标点星球/标注同样打开。
- [ ] **Step 3: 提交**（若有微调）`git commit -m "星图阶段2：收尾微调"`；无微调则本任务无提交。

---

## Self-Review（写完计划后核对过）

1. **Spec 覆盖**：§5.8 的匹配/列表/输入时/定位/打开/清除/快捷键七段各有任务（1/5/5/4+6/5/5+6/5）；§5.5 的「被锁定的星球」标注例外在 Task 2 `setSearchHighlight`；§5.7 的回车记录时机在 Task 5 Enter 第二分支；隐藏星团两条（搜索范围、恢复显示）在 Task 1 数据与 Task 6 编排；§7 场景 4 = Task 7 Step 2。
2. **Step 扫描**：每个代码步给签名与数值，无 TBD；Task 3/4 的 DOM 实现细节（CSS 结构）留给实现者，计划只定接口与数值。
3. **类型一致**：`SearchTarget`/`SearchResult`/`highlightParts` 在 Task 1 定义、Task 5/6 按名引用；`setDimmed` 第二参、`setSearchHighlight`、`setLockedPlanet`、`focusPlanetView`、`retarget` 的签名在 Task 2/3/4 定义、Task 6 按名引用。
4. **Review Focus**：五条各有归属（Task 1 用例 1、Task 1 数据 hiddenCluster + Task 6 编排、Task 4 每帧路径、Task 5 Enter 语义、Task 5 模式守卫）。
5. **比例**：计划约 300 行，低于设计文档；代码块只有测试断言与接口签名。

## 留给实现者的（按设计文档 §8 与阶段 1 的惯例）

- 结果列表的视觉细节（间距、滚动条样式）在既有 HUD 风格内自定。
- Reticle 的 DOM 结构与 CSS 写法。
- `matchTargets` 内部的数据结构（分组排序的实现方式）。
- `GHOST.planetOpacity` 的精确值在 0.08 附近自调（浏览器里看着自然即可）。
