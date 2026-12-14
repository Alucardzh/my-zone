# 星图亮度设置面板 — 短设计（2026-12-14）

## 意图

用户试用后确认了聚焦亮度的合适值（辉光 0.1），但要求把这些数值开放给用户自己调：
齿轮按钮（放在「检测连接」左边）→ 点击后在**画面中间**弹出一个设置面板，里面是
**水平滑杆（slide 拖拽）**，带默认值与上下限。

## 开放给用户的三个亮度（每个都有默认值 / 下限 / 上限 / 持久化）

| 滑杆 | 控制什么 | 默认 | 下限 | 上限 | 对应设置项 |
|---|---|---|---|---|---|
| 聚焦辉光 | 聚焦星团时的辉光强度（`focusDim=1` 时的 bloom strength） | 0.1 | 0 | 0.9 | `RENDER.bloomStrength`（非聚焦基准不变 0.9，聚焦值 = 基准与聚焦值随 focusDim 插值） |
| 星团核心亮度 | 聚焦星团核心的剩余亮度（`coreFocusScale`） | 0.3 | 0 | 1 | `RENDER.coreFocusScale` |
| 星球亮度 | 聚焦时星球的剩余亮度（`planetFocusScale`，0 = 剪影） | 0 | 0 | 1 | `RENDER.planetFocusScale` |

- 滑杆拖动**实时生效**（不等确认按钮）；面板关开不重置。
- **持久化到 localStorage**（键 `starmapBrightness`，JSON 三字段），与既有
  `sidebarCollapsed` 同模式；加载时读回，越界或缺失回退默认值。
- settings.ts 里的值仍是**出厂默认**；用户调的值存 localStorage 并在运行时覆盖
  （`settings.ts` 的对象在运行时被改写——模块单例，改字段即全局生效）。
- 非聚焦（全景）的观感不变：滑杆只管「聚焦状态下的三个压暗值」。

## UI

- Header 右侧：「检测连接」按钮左边加一个齿轮按钮（`material-symbols-outlined` 的 `settings` 图标，尺寸与相邻按钮一致）。
- 点击齿轮 → **画面中间**弹出模态面板（居中、`bg-[#0a0f1c]/95 backdrop-blur-xl` 圆角卡片，与
  登录卡片/对话框同风格）；三条水平滑杆（`<input type="range">`，各带标签与当前数值）；
  右上角 × 关闭；点面板外（遮罩）也关闭。Esc 关闭。
- 齿轮按钮不属于星图画布（在 Header 里），面板用 Teleport 到 body 的普通 DOM（不用星图的
  标注图层），不受画布事件影响。

## 实现要点（给定，不留给实现者猜）

- 滑杆 v-model 绑到 `stores/ui.ts` 的 `brightness = ref({ focusBloom, coreGlow, planetGlow })`
  （localStorage 读回 + 越界回退），watch 写回 localStorage 并把三个值写进
  `settings.ts` 的 `RENDER` 对应字段（运行时覆盖）。
- `GalaxyView` 现有的聚焦调光链路**不改**：它读的就是 `RENDER.bloomStrength` /
  `RENDER.coreFocusScale` / `RENDER.planetFocusScale`，运行时改字段即生效。
- 辉光滑杆映射：面板值 0–1 直接是「聚焦足时的 bloom strength」；StarScene 的
  `setBloomStrength(bloomStrength + (面板值 − bloomStrength) × focusDim)` 换算不变，
  只是基准 `RENDER.bloomStrength` 与目标值从面板来。
- 齿轮按钮/面板不进 `dist` 的星图专属逻辑（它们是普通 Vue 组件），生产包无裁剪问题。

## 非目标

- 不做「恢复默认」按钮（删 localStorage + 刷新即可；需要时再加）。
- 不开放其它数值（巡航速度、彗尾长度等仍只在 settings.ts）。
- 不改后端。

## Approaches（考虑过的方式）

1. **面板 + 三个滑杆 + localStorage（本设计）**——直观、实时生效、持久化；工作量小。
2. 只做隐藏式高级设置（URL 参数 `?bright=...`）——省 UI 但用户要求的是可见的滑杆面板，不符。
3. 接后端配置接口——为三个视觉数值加后端不值（无多设备同步诉求），否。

选 1。

## 验收

- 齿轮点击弹出面板于画面中间；三个滑杆拖动实时改变聚焦后的辉光 / 核心亮度 / 星球亮度；
- 刷新页面后滑杆位置与效果保持（localStorage）；
- `.env` 里手填的超界值不影响（面板值只在 localStorage 层）；
- 三道质量门全绿。
