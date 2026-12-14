# 星图亮度设置面板实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **执行方式（用户既定）**：Native 模式——控制者自查自实现，逐任务记台账。

**Goal:** Header 加齿轮按钮，点击后在画面中间弹出亮度设置面板，三个水平滑杆（聚焦辉光 / 星团核心亮度 / 星球亮度）实时生效并持久化到 localStorage。

**Architecture:** 面板是普通 Vue 组件（Teleport 到 body，与星图画布解耦）；三个滑杆的值存 `stores/ui.ts` 的 `brightness`（localStorage 持久化 + 越界回退），watch 把值写进 `settings.ts` 的 `RENDER` 对应字段——`GalaxyView` 的聚焦调光链路读 `RENDER.*`，运行时改字段即全局生效，链路零改动。

**Tech Stack:** Vue 3 + Pinia + Tailwind（`<input type="range">` 原生滑杆）。

**Spec:** `docs/superpowers/specs/2026-12-14-brightness-panel-design.md`

## Global Constraints

- 三个滑杆：聚焦辉光（`RENDER.bloomStrength` 的聚焦目标值，默认 0.1 / 0–0.9）、星团核心亮度（`RENDER.coreFocusScale`，默认 0.3 / 0–1）、星球亮度（`RENDER.planetFocusScale`，默认 0 / 0–1）。
- 拖动实时生效；localStorage 键 `starmapBrightness`（JSON），加载越界 / 缺失回退默认。
- settings.ts 里的值为出厂默认；运行时由 store 覆盖（模块单例改字段）。
- 非聚焦（全景）观感不变；巡航 / 迁移 / 搜索链路不动。
- 中文注释与提交信息；不在每帧路径里新分配对象。

## File Structure

```
frontend/src/components/galaxy/BrightnessPanel.vue   新建：居中模态面板（三条滑杆）
frontend/src/stores/ui.ts                            改：brightness 状态 + localStorage + 应用到 RENDER
frontend/src/components/layout/Header.vue            改：齿轮按钮（刷新左边）
frontend/src/components/galaxy/scene/effects.ts      改：setBloomStrength 已存在（无需动）
frontend/src/components/galaxy/scene/StarScene.ts    改：coreFocusScale / planetFocusScale 的读取点确认（读 RENDER.*，运行时改字段即生效）
```

---

### Task 1: store 的 brightness 状态与 RENDER 运行时覆盖

**Files:**
- Modify: `frontend/src/stores/ui.ts`、`frontend/src/components/galaxy/settings.ts`（注释：说明运行时会被面板覆盖）

**Interfaces:**
- Produces（`stores/ui.ts`）：
  - `brightness = ref<{ focusBloom: number; coreGlow: number; planetGlow: number }>`；
  - 默认值 `{ focusBloom: 0.1, coreGlow: 0.3, planetGlow: 0 }`；localStorage 键 `starmapBrightness`，
    加载时逐字段校验（数字且在上下限内，否则回退该字段默认）；
  - `setBrightness(patch)`：合并写回 localStorage，并**立即**把三个值写进 `settings.ts` 的
    `RENDER`（运行时覆盖：`RENDER.bloomStrength` 保留原基准不动——面板的 focusBloom 存到
    **新键** `RENDER.focusBloomStrength`，聚焦调光公式改读它；`RENDER.coreFocusScale` /
    `RENDER.planetFocusScale` 直接覆盖）；
  - 模块加载时（store 初始化）就读 localStorage 并应用一次（刷新页面后面板值直接生效）。

**注意**：`RENDER.bloomStrength` 是非聚焦基准（0.9）不能被面板覆盖；面板的 focusBloom 需要
一个独立字段 `RENDER.focusBloomStrength`（默认 0.1），`StarScene` 的聚焦调光公式
`setBloomStrength(bloomStrength + (0.1 − bloomStrength) × focusDim)` 改为
`setBloomStrength(bloomStrength + (RENDER.focusBloomStrength − bloomStrength) × focusDim)`。

- [ ] **Step 1: settings.ts 加 `RENDER.focusBloomStrength = 0.1`；StarScene 聚焦公式改读它。**
- [ ] **Step 2: ui.ts 实现 brightness / setBrightness / 初始应用。**
- [ ] **Step 3: 质量门 + 提交** `星图亮度面板：store 状态与 RENDER 运行时覆盖（focusBloom 独立字段）`

### Task 2: 齿轮按钮 + 居中面板

**Files:**
- Create: `frontend/src/components/galaxy/BrightnessPanel.vue`
- Modify: `frontend/src/components/layout/Header.vue`、`frontend/src/components/galaxy/GalaxyView.vue`（挂载）

**Interfaces:**
- `Header.vue`：「检测连接」按钮左边加齿轮按钮（`settings` 图标，同尺寸圆形样式），
  `@click` 打开面板（面板挂在 `GalaxyView` 还是 Header？**裁定：Teleport 到 body 的全局组件**，
  由 `uiStore.brightnessPanelVisible` 控制显隐——两个入口都可能要开它，store 管状态）。
- `BrightnessPanel.vue`：居中卡片（`fixed inset-0 z-50 flex items-center justify-center` +
  遮罩 + `bg-[#0a0f1c]/95 backdrop-blur-xl rounded-2xl` 卡片）；三条水平滑杆
  （`<input type="range" min max step=0.01>`，标签 + 当前数值两位小数）；右上角 × 关闭；
  遮罩点击 / Esc 关闭；滑杆 `@input` 直接调 `uiStore.setBrightness`（实时生效）。
- Esc 关闭：与星图 Esc（退出聚焦）的冲突——面板打开时星图的 onKeyDown 要跳过
  （`uiStore.brightnessPanelVisible` 时 return）。
- [ ] **Step 1: 实现 BrightnessPanel.vue + Header 齿轮 + GalaxyView Esc 守卫。**
- [ ] **Step 2: 自查**：①滑杆拖动立即看到聚焦亮度变化（先聚焦再拖动）；②面板开着时巡航被阻塞（cruiseBlockers 加 `brightnessPanelVisible`）；③刷新后滑杆位置保持。
- [ ] **Step 3: 质量门 + 提交** `星图亮度面板：齿轮按钮与居中滑杆面板（实时生效、localStorage 持久化）`

### Task 3: 浏览器验收 + 收尾

- [ ] **Step 1: 三道质量门。**
- [ ] **Step 2: 浏览器验收**：齿轮位置（刷新左边）、面板居中弹出、三条滑杆实时效果、
  刷新保持、Esc / 遮罩关闭、巡航阻塞、聚焦调光联动（拖辉光滑杆 → 聚焦观感变化）。
- [ ] **Step 3: 台账记录；构建 dist；提交（如有微调）+ push。**

---

## Self-Review

1. **Spec 覆盖**：三个滑杆、齿轮位置、居中弹出、实时生效、持久化、Esc/遮罩关闭、巡航阻塞——spec 每条都有任务。
2. **Step 扫描**：focusBloom 独立字段的必要性写明（bloomStrength 是非聚焦基准，不能被覆盖）。
3. **类型一致**：`brightness` 三字段与面板滑杆一一对应。
4. **Review Focus**（spec）：实时生效 → Task 2 自查 1；持久化 → Task 2 自查 3；巡航阻塞 → Task 2 自查 2。
5. **比例**：小改动，短设计 + 3 任务。
