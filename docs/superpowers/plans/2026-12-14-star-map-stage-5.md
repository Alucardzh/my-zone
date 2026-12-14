# 三维星图 · 阶段 5（科技感加强）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **执行方式（2026-12-14 用户指示）**：子代理额度到 2026-12-17（周三）才恢复；**控制者自查自实现**（Native 模式），每任务自查结果记台账；额度恢复后的整支分支终审照常走。

**Goal:** 设计 §5.9 的加强项 6–10：彗尾轨道（星球身后渐隐光尾，聚焦保留极淡整圈轨道线）、搜索脉冲（搜索/定位时从目标荡出雷达波）、夜面城市灯光（可连接星球夜面细碎亮点，不可连接是死星）、HUD 遥测（角落一行小字：星团数、星球数、会话跃迁次数，只内存计数）、跃迁光条（镜头飞行时背景星点拉成短线）。

**Architecture:** 全部是视觉层增强——彗尾是每颗星球一段渐隐的点/线带（跟随轨道位置与朝向）；搜索脉冲是 DOM 圆环动画（复用瞄准框图层的位置口径）+ 雷达波 shader 精灵二选一（裁定 DOM，便宜且够）；夜面灯光用夜半球贴点（贴图叠加，按状态开关）；遥测是 HUD 一行小字（Vue 响应式，数据来自 scene.debugState + GalaxyView 计数器）；跃迁光条在背景星空层按镜头速度拉伸星点尺寸/位置（background.ts 已有分层，加速度读取）。

**Tech Stack:** three.js（彗尾、夜面灯光、跃迁光条）+ Vue（遥测、搜索脉冲 DOM）。纯函数不新增（各项都是接线与视觉，无可抽的算法）——唯一例外是跃迁次数计数器（纯累加，不设模块）。

**Spec:** `docs/superpowers/specs/2026-12-08-star-map-design.md` §5.9 加强项 6–10（326–332 行）、§6（阶段 5，验收=用户验收）。

## Global Constraints

- **顺序**：按 6→7→8→9→10 做，「时间不够可以从后往前砍」——预算允许就全做。
- 可调数值一律进 settings.ts（`COMET` / `PULSE` / `NIGHTLIGHTS` / `TELEMETRY` / `WARP` 组）；不在每帧里新分配对象；`core/` 纯度不变；中文注释与提交信息。
- 阶段 1–4 的行为不回退（迁移、摊平、巡航、搜索、锁定）。
- 验收=用户验收（§6）；控制者做数据级验收 + 浏览器截图，观感最终由用户定。

## Review Focus

1. **彗尾方向与渐隐**：光尾在星球身后（轨道运动的反方向），不遮挡星球本体与图标；透明度沿尾部衰减；聚焦时整圈轨道线仍以极淡不透明度保留（可读性优先）。→ Task 1 自查 + 截图。
2. **搜索脉冲不挡点**：脉冲圆环是 `pointer-events: none` 的 DOM 层；只在你搜索/定位的目标处出现一次，不循环轰炸。→ Task 2 实现。
3. **夜面灯光不与搜索淡化打架**：不可连接（UNAVAILABLE）无灯光、可连接（AVAILABLE / BACKUP_AVAILABLE）有、检测中（CHECKING）闪烁；淡化（dim）时灯光跟着暗。→ Task 3 自查。
4. **遥测每帧不触发 Vue 重渲染风暴**：遥测一行小字用「每 0.5 秒更新一次」节流，不逐帧 set。→ Task 4 实现。
5. **跃迁光条只随镜头速度出现**：静止时星点是圆点（现状），飞行中拉成短线；长度与速度成正比且封顶。→ Task 5 自查 + 截图。

---

## File Structure

```
frontend/src/components/galaxy/scene/StarScene.ts         改：彗尾（T1）、夜面灯光（T3）、跃迁计数与光条（T5）
frontend/src/components/galaxy/scene/LabelLayer.ts        不动
frontend/src/components/galaxy/scene/Reticle.ts           不动
frontend/src/components/galaxy/scene/ReticlePulse.ts      新建：搜索脉冲 DOM 层（T2）
frontend/src/components/galaxy/scene/background.ts        改：跃迁光条（T5，星点拉线）
frontend/src/components/galaxy/scene/assets.ts            改：夜面灯光贴图（T3）
frontend/src/components/galaxy/GalaxyView.vue             改：遥测 HUD（T4）、搜索/定位触发的脉冲接线（T2）、跃迁计数（T5）
frontend/src/components/galaxy/settings.ts                改：COMET / PULSE / NIGHTLIGHTS / TELEMETRY / WARP 组
frontend/src/components/galaxy/GalaxyView.vue             遥测 DOM（T4）
```

---

### Task 1: 彗尾轨道（§5.9-6）

**Files:**
- Modify: `frontend/src/components/galaxy/scene/StarScene.ts`、`frontend/src/components/galaxy/settings.ts`（`COMET` 组）

**Interfaces:**
- Produces:
  - `settings.ts`：`COMET = { tailLengthPx: 34, tailPoints: 12, tailOpacity: 0.55, focusedOrbitOpacity: 0.08, fadeSeconds: 0.4 }`（数值在浏览器里可微调；focusedOrbitOpacity 是「聚焦时整圈轨道线的极淡不透明度」）。
  - 每颗星球一条彗尾：`THREE.Points`（`tailPoints` 个点，沿「轨道运动反方向」排布，间距随热度略宽）——**实现**：星球组下挂一个 Points，几何体是沿 −v 方向的直线点列（v = 公转切向，从 `orbitSpeed × 半径` 与角度差分）；材质用现有 `dotTexture`，透明度沿点序衰减（顶点色 alpha 需 vertexColors 的 RGBA——Points 材质用 vertexColors + 每点颜色乘透明度即可，additive blending）。
  - 彗尾在星球公转时每帧重排（12 个点 × 150 星球 = 1800 点，浮点写入，量级可接受；复用 Float32Array，不重建缓冲）。
  - **聚焦可读性**：聚焦某星团时该星团的整圈轨道线不透明度降到 `COMET.focusedOrbitOpacity`（不是 0）。
- [ ] **Step 1: 实现（COMET 组 + 彗尾 Points + 聚焦轨道线保留）。**
- [ ] **Step 2: 自查**：①拖拽中的星球彗尾跟随（切向暂停）；②迁移中彗尾方向跟着新轨道切向走；③摊平形态下彗尾在平面内；④搜索淡化时彗尾跟着 dim 变暗；⑤每帧写入复用缓冲。
- [ ] **Step 3: 质量门 + 截图 + 提交** `星图阶段5：彗尾轨道（星球身后渐隐光尾，聚焦保留极淡轨道线）`

### Task 2: 搜索脉冲（§5.9-7）

**Files:**
- Create: `frontend/src/components/galaxy/scene/ReticlePulse.ts`
- Modify: `frontend/src/components/galaxy/scene/StarScene.ts`（挂载与触发接口）、`frontend/src/components/galaxy/GalaxyView.vue`（搜索开始 / 定位时触发）、`frontend/src/components/galaxy/settings.ts`（`PULSE` 组）

**Interfaces:**
- Produces:
  - `settings.ts`：`PULSE = { durationSeconds: 0.9, maxRadiusPx: 120, rings: 2, color: '#63b774' }`。
  - `createReticlePulse(container)`：`pulseAt(x, y, color?)`——在该坐标荡出 `rings` 圈雷达波（CSS border 圆环，scale 从 0.2 到 1、opacity 1→0，时长 `durationSeconds`，错开 0.15s）；动画结束自清 DOM；`dispose()`。
  - 触发点（GalaxyView）：搜索**开始**（空查询 → 有查询词的瞬间）在搜索框下方中心荡一次；**定位**（requestLocate 的星球行）在该星球的屏幕位置荡一次（飞行动画期间星球在动——脉冲固定在触发时的屏幕位置，简单且视觉够）。
  - `pointer-events: none`；z-index 与瞄准框同层（不挡点击）。
- [ ] **Step 1: 实现 + 接线。**
- [ ] **Step 2: 自查**：①连续定位不堆 DOM（每次触发自清）；②Esc 清搜索时不触发脉冲（只有开始与定位触发）；③预览页同路径。
- [ ] **Step 3: 质量门 + 提交** `星图阶段5：搜索与定位的雷达波脉冲`

### Task 3: 夜面城市灯光（§5.9-8）

**Files:**
- Modify: `frontend/src/components/galaxy/scene/assets.ts`（灯光贴图）、`frontend/src/components/galaxy/scene/StarScene.ts`、`frontend/src/components/galaxy/settings.ts`（`NIGHTLIGHTS` 组）

**Interfaces:**
- Produces:
  - `settings.ts`：`NIGHTLIGHTS = { scale: 0.96, opacity: 0.85, twinkleSpeed: 2.2, unlitOpacity: 0 }`。
  - `assets.ts`：`createNightLightsTexture()`——一次性生成一张「半球细碎亮点」贴图（随机点阵聚在半球内，与 createPlanetTexture 同模式；用 hashUnit 保持确定性或一次性生成皆可——**裁定用一次性 Math.random**：这是贴图细节不是布局，B1 审查对 createPlanetTexture 的先例）。
  - 每颗星球加一层 `NIGHTLIGHTS.scale` 大小的贴图 Mesh（共享星球几何体），材质 `AdditiveBlending`、贴图旋转与星球同步（挂星球组下同 rotation.x 起始角）；**夜面**= 背离主星（点光源在主星）的一侧——实现上让灯光贴图始终朝「背离主星方向」的半球（每帧按星球世界位置与原点的方向旋转贴图组），灯光明暗按 `connectionStatus`：AVAILABLE / BACKUP_AVAILABLE → opacity 目标 `NIGHTLIGHTS.opacity` + 微闪烁；UNAVAILABLE → `unlitOpacity`（0，死星）；CHECKING / UNTESTED → 0.3 × opacity（待定状态弱光）。
  - 搜索淡化（dim）时灯光跟着乘 dim。
- [ ] **Step 1: 实现。**
- [ ] **Step 2: 自查**：①灯光不跑到昼面（旋转跟随方向）；②迁移/摊平时跟随；③200 个额外 Mesh 的性能（共享几何体、每帧只改不透明度与旋转，无重建）。
- [ ] **Step 3: 质量门 + 截图 + 提交** `星图阶段5：夜面城市灯光（可连接的星球夜面亮点，不可连接是死星）`

### Task 4: HUD 遥测（§5.9-9）

**Files:**
- Modify: `frontend/src/components/galaxy/GalaxyView.vue`、`frontend/src/components/galaxy/settings.ts`（`TELEMETRY` 组）

**Interfaces:**
- Produces:
  - `settings.ts`：`TELEMETRY = { updateIntervalMs: 500, format: '星团 {clusters} · 星球 {planets} · 跃迁 {jumps}' }`（format 是模板串）。
  - GalaxyView 模板加一行角落小字（右下角图例上方），显示星团数、星球数、本次会话跃迁次数；**每 0.5 秒节流更新**（不逐帧 set）；跃迁 = 每次 `rig.flyTo`（GalaxyView 里所有 flyTo 调用点的公共入口 `flyToCounted()`——或直接在 animate 里检测 `rig.isFlying()` 的上升沿，裁定后者：一处改动覆盖全部飞行）。
  - 只在内存计数，不落库。
- [ ] **Step 1: 实现。**
- [ ] **Step 2: 自查**：①空星图显示 0/0/0；②节流（500ms 一次 Vue set）；③巡航 / 预览页照常。
- [ ] **Step 3: 质量门 + 提交** `星图阶段5：HUD 遥测（星团数、星球数、会话跃迁次数）`

### Task 5: 跃迁光条（§5.9-10）+ 收尾验收

**Files:**
- Modify: `frontend/src/components/galaxy/scene/background.ts`、`frontend/src/components/galaxy/scene/StarScene.ts`（每帧把镜头速度传给背景）、`frontend/src/components/galaxy/settings.ts`（`WARP` 组）

**Interfaces:**
- Produces:
  - `settings.ts`：`WARP = { maxStretchPx: 26, speedRef: 60, minSpeed: 8 }`。
  - `background.ts`：星点拉线——镜头速度（每帧记录 camera.position 与上一帧的差 × fps）超过 `minSpeed` 时，各层星点的绘制从「点」改为「沿运动反方向的短线」（顶点位置偏移 length × 反方向；用每层的 position attribute 增加第二组顶点或改用 LineSegments——**裁定**：三层星空已是 THREE.Points；改 LineSegments 要重建几何，代价大。**实现**：给 Points 材质的贴图换成「可拉伸的短线贴图」不可行（Points 是方形的）。**最终裁定**：新增三层 LineSegments 星线（与现有星点同位置、默认不可见），速度超阈值时切换可见性并把每条线的长度按速度设置——只在飞行期间可见，静止时隐藏，切换成本低）。
  - StarScene：每帧算镜头速度传入 background（`setWarp(speedPxPerSec)`）。
- [ ] **Step 1: 实现。**
- [ ] **Step 2: 自查**：①静止不出现（速度 < minSpeed）；②飞行中长度封顶；③摊平/巡航/搜索下不干扰；④每帧无重建（线段端点写入复用缓冲）。
- [ ] **Step 3: 质量门 + 全项目收尾验收（截图 + 台账）+ 提交** `星图阶段5：跃迁光条（镜头飞行时背景星点拉成短线）`

---

## Self-Review

1. **Spec 覆盖**：加强项 6–10 各一个任务；「聚焦保留极淡整圈轨道线」在 T1；「从后往前砍」的顺序约束记录在 Global Constraints。
2. **Step 扫描**：每个视觉项都有明确实现路径与自查项；「搜索脉冲 DOM vs shader」与「跃迁光条 LineSegments vs Points 贴图」两处实现方式做了裁定。
3. **类型一致**：各 settings 组名与 File Structure 对齐。
4. **Review Focus**：五条各有归属（T1 自查 1、T2 自查 2、T3 自查 3、T4 自查 4、T5 自查 5）。
5. **比例**：与阶段 4 相当。

## 留给实现者的

- 彗尾点的间距与透明度曲线（浏览器里调）。
- 夜面灯光贴图的点密度。
- 跃迁光条的出现阈值（WARP.minSpeed）。
