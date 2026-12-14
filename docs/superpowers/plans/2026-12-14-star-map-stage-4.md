# 三维星图 · 阶段 4（形态切换与闲置巡航）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **执行方式（2026-12-14 用户指示）**：子代理额度到 2026-12-17（周三）才恢复；**控制者自查自实现**（Native 模式），每任务自查结果记台账；额度恢复后的整支分支终审照常走。

**Goal:** 开关关闭时画面拉近自动摊平成平面（空间记忆延续）、拉远恢复立体；60 秒闲置进入巡航（镜头全景缓慢环绕），任何输入 1 秒内恢复原视角与形态；「星图始终三维」开关打开则从不摊平。

**Architecture:** 每个星团存「立体位置」与「平面位置」两套值，场景用「摊平程度 flatness ∈ [0,1]」插值（位置线性、轨道面朝向球面插值）；平面位置 = 立体位置的方位角与半径不变、高度归零 + 平面内松弛推开（纯函数 `flatLayout`）；缩放阈值（z < 0.5 摊平 / z > 0.75 立体，缓冲带防抖）驱动 flatness 目标，1.2 秒变形动画；闲置巡航是 GalaxyView 的输入计时状态机（60 秒 → 保存视角 → 全景环绕 1°/s → 任何输入 1 秒飞回）；开关存 localStorage、默认关闭。

**Tech Stack:** 纯函数（flatLayout、巡航状态机的判定部分）用 vitest；插值在 StarScene 每帧路径；状态机在 GalaxyView。

**Spec:** `docs/superpowers/specs/2026-12-08-star-map-design.md` §5.13（形态切换与闲置巡航，371–405 行）、§6（阶段 4）、§7 场景 9–12（验收）。

## Global Constraints

（§5.13 原文照抄。）

- **平面形态**：每个星团保留立体时的**方位角和离主星的距离**，只是**高度归零**；立体时投影后重叠的星团在平面内松弛推开；航线、热度排名、标注、时间膨胀、悬停锁定、搜索、编辑拖拽**全部照常工作**；聚焦时镜头改为俯视（默认离水平面 60°）。
- **形态跟随缩放**（仅开关关闭时）：`z = 镜头到目标点的距离 ÷ 全景距离`；`z < 0.5` 摊平、`z > 0.75` 恢复立体，中间是缓冲带；**变形动画 1.2 秒**；在立体全景里点星团：摊平和飞行同时开始。用缩放判断（不用接近度）、用阈值加缓冲带（不和滚轮连续联动）。
- **闲置巡航**（与开关无关）：60 秒无任何操作进入；进入前保存当前镜头和形态；平面状态先展开回立体再退全景环绕，环绕速度 **1°/s**，星球全速公转，星球名淡出；任何输入 1 秒内飞回保存的视角并恢复该视角对应的形态。
- **不进入巡航**：对话框或右键菜单打开、编辑模式开启、搜索框有内容、有锁定星球、指针按着；从别的标签页切回来计时清零。
- **防误点**：按下和松开之间目标移动超过拖动阈值的点击作废（既有规则，确认在巡航恢复与变形中生效即可）。
- **开关**：「星图始终三维」，打开则从不摊平、闲置巡航照常；localStorage 持久化；默认关闭。
- **设置集中**：两个缩放阈值、闲置时长、变形时长、巡航速度、俯视角集中在**一个有名字的设置对象**（默认值内聚），方便以后接设置界面。
- 可调数值一律进 settings.ts；`core/` 不依赖 three.js / Vue / DOM；每帧无新分配；中文注释与提交信息。

## Review Focus

1. **缓冲带防抖**：z 在 0.5–0.75 之间反复滚动不切换形态（滞后判定：flatness 的目标只在越过对侧阈值时翻转）。→ Task 1 用例 + Task 5 浏览器验证 9。
2. **平面重叠推开**：立体时上下叠着的星团摊平后在平面内不重叠（松弛收敛）；且推开不改变「方位角 ≈ 立体时的方位角」的空间记忆（推开的位移是小的）。→ Task 1 用例。
3. **巡航恢复的视角与形态**：从「平面 + 聚焦」进入巡航，退出时恢复「平面 + 聚焦」；从立体全景进入，恢复立体全景。→ Task 3 状态机 + Task 5 验证 10。
4. **不进入巡航的条件**：编辑模式 / 搜索有词 / 锁定中 / 右键菜单开 / 指针按着 / 切标签页回来——计时清零或根本不进入。→ Task 3 用例 + Task 5 验证 11。
5. **变形途中的一切交互**：摊平动画中点击（防误点作废）、拖拽、搜索、迁移——全部照常或排队，不崩、不卡死。→ Task 2 自查 + Task 5 验证。

---

## File Structure

```
frontend/src/components/galaxy/core/flatLayout.ts            新建：平面布局纯函数（方位角/半径保持、高度归零、平面内松弛）
frontend/src/components/galaxy/core/__tests__/flatLayout.test.ts
frontend/src/components/galaxy/core/cruise.ts                新建：闲置巡航的判定纯函数（该不该进入、该不该退出）
frontend/src/components/galaxy/core/__tests__/cruise.test.ts
frontend/src/components/galaxy/settings.ts                   改：FORM 组（两阈值、闲置时长、变形时长、巡航速度、俯视角）
frontend/src/components/galaxy/scene/StarScene.ts            改：星团双位置（立体/平面）与 flatness 插值、聚焦俯视、setFlatnessTarget
frontend/src/components/galaxy/GalaxyView.vue                改：缩放驱动的形态判定（z 阈值 + 缓冲带）、闲置巡航状态机、开关读写
frontend/src/components/layout/Sidebar.vue                   改：「星图始终三维」开关（底部一行）
frontend/src/stores/ui.ts                                    改：always3D 状态 + localStorage
```

---

### Task 1: 平面布局纯函数（core/flatLayout.ts）— TDD

**Files:**
- Create: `frontend/src/components/galaxy/core/flatLayout.ts`、`core/__tests__/flatLayout.test.ts`
- Modify: `frontend/src/components/galaxy/settings.ts`（`FORM` 组）

**Interfaces:**
- Consumes: `ClusterPlacement`（layoutStarMap 的输出，含立体位置 position 与 rank）。
- Produces:
  - `settings.ts` 新组（一个对象、设计点名要集中）：
    ```ts
    export const FORM = {
      flatBelowZoom: 0.5,      // z < 0.5 摊平
      solidAboveZoom: 0.75,    // z > 0.75 恢复立体
      morphSeconds: 1.2,       // 变形动画时长
      idleSeconds: 60,         // 闲置进入巡航
      cruiseSpeedDegPerSec: 1, // 巡航环绕速度
      focusElevationDeg: 60,   // 平面形态聚焦时镜头离水平面的俯角
      recoverSeconds: 1.0,     // 巡航退出时飞回保存视角的时长
    }
    ```
  - `flatPositions(placements: ClusterPlacement[]): Map<number, Vec3>`——每个星团的平面位置：方位角与水平距离保持立体值（`atan2(x, z)` 与 `sqrt(x² + z²)`）、高度归零（y = 0）；然后平面内松弛推开（复用 starMapLayout 的松弛思路：迭代推开重叠对、带一个很小的向「保位锚点」的回收），保证位移是小的（不破坏空间记忆）。
  - `cruise` 的判定在 Task 3，本文件不含。

- [ ] **Step 1: 写失败测试**（≥6 条）：①高度归零且方位角 / 水平距离与立体一致（空间记忆）；②上下叠着的两个星团（x/z 相近、y 相差大）摊平后被推开（距离 ≥ 半径和 + 最小间距）；③本来就在水平方向分开的星团摊平后位置不变（无重叠则不动）；④推开位移有界（不超过某上限——空间记忆不被大位移破坏）；⑤空输入返回空 Map；⑥确定性（同输入两次调用结果逐位相同）。
- [ ] **Step 2: RED 确认。**
- [ ] **Step 3: 实现**（松弛参数进 LAYOUT 或 FORM——推开强度与迭代数）。
- [ ] **Step 4: GREEN + 整套 258 全绿。**
- [ ] **Step 5: 提交** `星图阶段4：平面布局纯函数（方位角与半径保持、高度归零、平面内松弛推开）`

### Task 2: 场景的双位置插值（StarScene）

**Files:**
- Modify: `frontend/src/components/galaxy/scene/StarScene.ts`

**Interfaces:**
- Consumes: Task 1 的 `flatPositions`；现有 `ClusterNode`（center、axis、group、inverseQuaternion）、迁移插值、聚焦视角 `focusView`。
- Produces:
  - `ClusterNode` 加 `flatPosition: Vec3`（建组时由 Task 1 算出）与「立体位置」的引用就是现有 center 的原始值。
  - `StarScene.setFlatnessTarget(target: number): void`——flatness 目标（0 = 立体，1 = 平面）；每帧以 0.12 平滑逼近？**不**——设计要求变形动画 1.2 秒、easeInOutCubic（与迁移同一套），所以用「elapsed 推进 + easeInOutCubic」的动画（同迁移插值模式），不是逐帧平滑。
  - 每帧（星团循环开头）：`currentFlatness` 下 `position = lerp(立体位置, flatPosition, k)`；轨道面朝向 = 立体 axis 与「(0,1,0)」（轨道面朝上）之间按 k 球面插值（Quaternion slerp）——星球、轨道环、图标、标注全部挂在组下自动跟随。
  - `focusView` 的聚焦视角在 flatness > 0 时改为俯视：方位角保持、极角 = `90° − FORM.focusElevationDeg`（俯视 60° = 极角 30°），距离不变。
  - **迁移与摊平共存**：迁移插的是 group.position（世界坐标）——摊平也插 group.position（局部？）。**裁定实现方式**：星团组的 position 由「迁移插值结果」与「摊平插值结果」合成——迁移在数据空间（重新落位），摊平在形态空间（同一落位的两个形态）。两者同时发生时：先算迁移插值位置（立体坐标系），再按 flatness 把 y 分量朝平面位置插值。实现时把「立体位置」定义为迁移完成后的位置（迁移进行中用插值位置）。自查项。
  - 航线细线与微粒终点跟随位置（既有每帧跟随已覆盖——迁移用；摊平每帧也在变，沿用同一条每帧跟随路径）。

- [ ] **Step 1: 实现**（flatPosition 建组、setFlatnessTarget、每帧插值、聚焦俯视）。
- [ ] **Step 2: 自查清单**：①摊平途中迁移（两套插值合成的正确性）；②锁定星球的镜头跟随（星球挂在组下，摊平带着走，retarget 自动）；③搜索幽灵化（透明度通道独立）；④标注（DOM 投影读世界坐标，自动）；⑤每帧无新分配（slerp 用复用的 Quaternion）。
- [ ] **Step 3: 质量门 + 提交** `星图阶段4：星团双位置与摊平插值（位置线性、轨道面朝向球面插值）`

### Task 3: 缩放驱动的形态判定 + 闲置巡航状态机（GalaxyView）+ 开关 — TDD（判定部分）

**Files:**
- Create: `frontend/src/components/galaxy/core/cruise.ts`、`core/__tests__/cruise.test.ts`
- Modify: `frontend/src/components/galaxy/GalaxyView.vue`、`frontend/src/components/galaxy/scene/StarScene.ts`（setFlatnessTarget 已在 Task 2）、`frontend/src/stores/ui.ts`、`frontend/src/components/layout/Sidebar.vue`

**Interfaces:**
- Consumes: Task 2 的 setFlatnessTarget；`rig.zoomRatio()`（z）；`uiStore`。
- Produces:
  - `core/cruise.ts`：`shouldEnterCruise(idleSeconds: number, blockers: CruiseBlockers): boolean`、`CruiseBlockers = { editMode: boolean; hasSearchQuery: boolean; hasLockedPlanet: boolean; menuOpen: boolean; pointersDown: boolean }`；`shouldExitCruise(上次输入距现在秒数)` 任意输入即退。纯函数、可测。
  - `GalaxyView`：
    - 输入计时：任何指针 / 滚轮 / 键盘 / 触屏事件（已有的监听里都补一行 `lastInputAt = performance.now()`）；`visibilitychange` 回来时计时清零（§5.13 第 3 条）。
    - 每 1 秒一个轻量检查（或塞进 animate 每帧）：`now - lastInputAt ≥ FORM.idleSeconds × 1000 && !blockers` → 进入巡航。
    - 巡航进入：保存 `savedState = rig.current()` 与 `savedFlatnessTarget`；若在平面 → 先展开（setFlatnessTarget(0)）再 `rig.flyTo(overview, cruiseSeconds?)`；全景环绕 = 每帧 `rig.orbit(speed × dt 像素当量)` 或直接推 want.azimuth（用 cruiseSpeedDegPerSec × dt）。
    - 巡航退出（任何输入）：`rig.flyTo(savedState, FORM.recoverSeconds)` + `setFlatnessTarget(savedFlatnessTarget)`；1 秒内到位。
    - 形态判定（非巡航时每帧）：`z = rig.zoomRatio()`；`z < FORM.flatBelowZoom` → flatness 目标 1；`z > FORM.solidAboveZoom` → 目标 0；缓冲带内保持当前目标（滞后）。开关打开（`uiStore.always3D`）时目标恒 0。
    - 聚焦飞行与摊平同时开始：聚焦点星团时若 z < 0.5（开关关）→ 摊平目标照常设置——flyTo 的聚焦视角已在 Task 2 改为俯视，两者并发。
  - `stores/ui.ts`：`always3D = ref(localStorage.getItem('starmapAlways3D') === 'true')` + `toggleAlways3D()`（写回）。
  - `Sidebar.vue` 底部一行开关（复用现有开关样式）。

- [ ] **Step 1: TDD cruise.ts**（≥4 条用例：无阻塞且满时长 → true；任一 blocker → false；时长不足 → false；blockers 全 false 但时长刚好 → true）。
- [ ] **Step 2: 实现状态机与开关。**
- [ ] **Step 3: 自查**：①巡航中编辑模式被打开（点击铅笔也是输入）→ 先退出巡航再进编辑；②巡航中搜索（Ctrl+K 也是输入）→ 退出；③防误点规则在恢复途中生效（既有 resolveClick 位移判定，确认）；④变形途中 rebuild（改名）→ flatness 目标保持、节点重建后 flatPosition 重算。
- [ ] **Step 4: 质量门 + 提交** `星图阶段4：缩放驱动的形态判定（阈值加缓冲带）与闲置巡航状态机、始终三维开关`

### Task 4: 阶段 4 浏览器验收（§7 场景 9–12）

**Files:** 无新改动（除非验收发现补齐项）

- [ ] **Step 1: 三道质量门。**
- [ ] **Step 2: 浏览器验收**（窗口前台时由用户体感 + 手动驱动量值）：
  1. 场景 9：开关关闭，从全景拉近 z < 0.5 → 摊平动画 1.2s；临界附近小幅滚动不抖；拉远 z > 0.75 → 恢复立体。
  2. 场景 10：闲置 60s 进入巡航（镜头全景环绕 1°/s、星球全速公转）；动鼠标 1s 内回到原视角与形态。
  3. 场景 11：编辑模式 / 对话框 / 搜索有词 / 锁定中不进入巡航；切走标签页再切回计时清零。
  4. 场景 12：开关打开任何缩放都立体；关闭后照 9 行。
  5. 平面形态下：聚焦星团镜头俯视 60°；拖星球、搜索、标注照常。
  6. 空间记忆：摊平后星团的屏幕方位与立体时一致（左上还在左上）。
- [ ] **Step 3: 台账记结果；无补齐项则无提交。**

---

## Self-Review

1. **Spec 覆盖**：§5.13 的三种状态表（Task 2 场景、Task 3 状态机）、平面形态四条（Task 1 布局、Task 2 插值与俯视）、切换时机四条规则（Task 3）、开关（Task 3）、设置集中（Task 1 FORM 组）；§7 场景 9–12（Task 4）。
2. **Step 扫描**：可执行；「迁移与摊平共存」的合成方式给了明确裁定。
3. **类型一致**：`flatPositions` / `shouldEnterCruise` / FORM 组各处同名。
4. **Review Focus**：五条各有归属。
5. **比例**：与阶段 3 相当。

## 留给实现者的

- 平面松弛的迭代数与推开强度（在「位移小」与「不重叠」之间调）。
- 巡航环绕的实现选择（rig.orbit 像素当量 vs 直接推 want.azimuth）。
- 开关的 UI 摆放样式（Sidebar 底部，复用既有开关）。
