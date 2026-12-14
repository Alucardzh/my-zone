# 三维星图 · 阶段 3（引力与编辑对齐）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **执行方式更正（2026-12-14，用户指示）**：子代理额度到 2026-12-17（周三）才恢复；在此之前**控制者自查自实现**（Native 模式），每个任务完成后在台账记自查结果；额度恢复后的整支分支终审照常走。

**Goal:** 热度变化驱动排名迁移（星球滑到新轨道、星团沿航线滑动），编辑模式与右键菜单、状态表现、图例在三维场景下逐项核对补齐。

**Architecture:** 排名迁移做成场景的「重排」操作（不重建对象、星球节点原位插值到新轨道半径与相位）；10% 互换阈值与迁移排队是纯函数；星团迁移沿航线滑动复用星团的 center 插值；编辑对齐部分是对既有行为的核对清单 + 少量补齐。

**Tech Stack:** 纯函数用 vitest；场景插值在 StarScene 的每帧路径（复用 smoothToward / 现有缓冲）。

**Spec:** `docs/superpowers/specs/2026-12-08-star-map-design.md` §5.7（排名与迁移）、§5.10（编辑功能）、§6（阶段 3）、§7 场景 3/5/6（验收）。

## Global Constraints

（§5.7 原文照抄 + 阶段 2 已定的约定。）

- **只有名次真的互换才迁移**，且要求挑战者热度超出对方 **10% 以上**才互换；并列（id 升序的既有次序）不算互换。
- 打开页面时按当时排名一次排好，**不做过渡**（现状即如此——重建路径不动）。
- 之后每次热度变化重新计算排名，**触发迁移动画 1.2 秒**：星球平滑滑到新轨道半径与相位，星团沿航线滑动。
- **指针正悬停或按在某个目标上、镜头正在飞行时，迁移先排队，等空闲 0.4 秒后再执行。**
- 编辑模式里拖星球换星团只改变归属，不改变热度；手动排序（sort_order）只在对话框里编辑（阶段 2 已把它从环序里拿掉）。
- 可调数值一律进 `settings.ts`（阈值 10%、迁移时长 1.2s、排队空闲 0.4s、星团迁移速度等）；`core/` 不依赖 three.js / Vue / DOM；不在每帧里新分配对象；中文注释与提交信息。
- 阶段 2 的既有行为不回退（搜索筛选、幽灵化、瞄准框、锁定跟随）。

## Review Focus

1. **互换阈值的边界**：挑战者热度超出对方恰好 10%（相等）不互换；折算热度（`decayHeat` 到 now）参与比较而不是原始热度。→ Task 1 用例钉住。
2. **迁移排队**：悬停中 / 按住中 / 飞行中的迁移不能丢——队列在空闲 0.4s 后执行最后一次（中间的合并），不是逐个回放。→ Task 1 用例 + Task 4 浏览器验证。
3. **迁移与重建共存**：迁移动画途中发生重建（改名等）——迁移作废、按新数据重建，不得出现「滑到一半跳回」之外的状态错乱。→ Task 2 实现的自查项 + Task 4 验证。
4. **星团迁移与聚焦/锁定共存**：星团沿航线滑动时若正被聚焦或锁定，镜头目标点跟着走（GalaxyView 的每帧 retarget 已锁定星球——星球跟着星团走，镜头自然跟上；聚焦星团的规范状态因重建变了才飞，迁移不触发重建）。→ Task 3 自查 + Task 4 验证。
5. **热度并列的既有次序不抖动**：10% 阈值下接近的热度不会来回互换（滞后效应）——挑战者超出才换、换完之后原王者变成挑战者也要超出 10% 才换回。→ Task 1 用例。

---

## File Structure

```
frontend/src/components/galaxy/core/ranking.ts            新建：排名迁移的纯函数（应迁谁、迁移目标）
frontend/src/components/galaxy/core/__tests__/ranking.test.ts
frontend/src/components/galaxy/scene/StarScene.ts         改：迁移动画（星球插值到新轨道、星团沿航线滑动）、迁移队列
frontend/src/components/galaxy/GalaxyView.vue             改：recordVisit 后触发重排；核对清单的补齐项
frontend/src/components/galaxy/settings.ts                改：MIGRATION 组
frontend/src/components/galaxy/scene/LabelLayer.ts        不动（标注跟随星球节点，自动跟随迁移）
frontend/src/components/galaxy/scene/routeParticles.ts    改：星团迁移时航线终点跟随（微粒的 route.to 更新）
```

---

### Task 1: 排名迁移纯函数（core/ranking.ts）— TDD

**Files:**
- Create: `frontend/src/components/galaxy/core/ranking.ts`
- Test: `frontend/src/components/galaxy/core/__tests__/ranking.test.ts`
- Modify: `frontend/src/components/galaxy/settings.ts`（`MIGRATION = { swapThreshold: 0.10, animateSeconds: 1.2, idleSeconds: 0.4 }`）

**Interfaces:**
- Consumes: `decayHeat` from `./heat`；`rankPlanets` / `rankClusters` 语义（`core/clusterOrbits.ts` / `core/starMapLayout.ts`）。
- Produces:
  - `type PlanetMigration = { id: number; fromRing: number; fromSlot: number; fromSlots: number; toRing: number; toSlot: number; toSlots: number }`
  - `type ClusterMigration = { id: number; fromRank: number; toRank: number }`
  - `planetsToMigrate(before: PlanetRankInput[], after: PlanetRankInput[], now: number): PlanetMigration[]`
    - 用 `rankPlanets(before, now)` 与 `rankPlanets(after, now)` 分别重排（before/after 是热度变化前后的全量输入），对照新旧名次；**只有名次互换且挑战者折算热度超出被换者 `(1 + MIGRATION.swapThreshold)` 倍才产生迁移**——注意「超出 10% 以上」指 `challenger > incumbent × 1.10`（严格大于，相等不换）。并列重排（同分按 id）不算互换。环/槽位目标由 `assignOrbits` 语义给出（在 StarScene 接线时算，这里只给新旧名次与判定）。
  - `clustersToMigrate(beforeHeat: number[], afterHeat: number[], sortOrder: number[]): ClusterMigration[]`——同样的 10% 规则按星团热度比对（输入是按当前排序的数组）。
  - 迁移合并规则：同一星球同时有多条候选迁移（一进一出）取最终名次；队列合并（Task 2 用）：`mergeMigrations(pending: Migration[], next: Migration[])`——按 id 去重取最后一条。

- [ ] **Step 1: 写失败测试**（≥7 条）：恰好 10% 不互换、10.001% 互换；折算热度参与（原始热度高但衰减到低于对方的不换）；同分按 id 的并列不算互换；滞后性（A 换 B 后 B 要换回须超出 10%）；队列合并取最后；星团迁移的同样规则；空输入。
- [ ] **Step 2: RED 确认**（模块不存在）。
- [ ] **Step 3: 实现。**
- [ ] **Step 4: GREEN + 整套 244 全绿。**
- [ ] **Step 5: 提交** `星图阶段3：排名迁移纯函数（10% 互换阈值、折算热度判定、队列合并）`

### Task 2: 星球迁移动画（StarScene）

**Files:**
- Modify: `frontend/src/components/galaxy/scene/StarScene.ts`、`settings.ts`（Task 1 已加 MIGRATION 组）

**Interfaces:**
- Consumes: Task 1 的 `planetsToMigrate` / `mergeMigrations`；现有的 `createPlanet` / `PlanetNode`（`ring`、`orbitAngle`、`orbitSpeed` 字段）、`carryOrbitPhase`。
- Produces:
  - `StarScene.planetMigrations(migrations: PlanetMigration[]): void`——对每条迁移：目标环/槽位重算 `orbitSpeed`（`orbitSpeedFor(toRing)`）与目标轨道半径；动画 1.2 秒把节点的 `ring` 与半径插值过去（**实现方式**：节点加 `migration: { fromRadius, toRadius, fromAngleOffset, toAngleOffset, elapsed } | null`，每帧按 `elapsed / MIGRATION.animateSeconds` 的 easeInOutCubic 插值半径；相位用「旧槽位基础角 + delta → 新槽位基础角 + delta」的插值——delta 不变，只有基础角变，插值走最短弧）；动画结束把节点的 ring/orbitSpeed/slotAngle 落成目标值（此后 carryOrbitPhase 的口径与重建一致）。
  - 迁移期间节点正常参与拾取、标注、悬停锁定（`dragging` 星球不迁移——排队）。
  - **迁移与重建**：`setData` 重建时清掉全部进行中的迁移（节点都换了对象）；`carryOrbitPhase` 已按 id 保留相位——重建后的位置与迁移目标天然一致（迁移改的就是 rank，重建也按新 rank 排）。

- [ ] **Step 1: 实现**（星球迁移插值 + `setData` 清理）。
- [ ] **Step 2: 自查清单**（写进报告）：①迁移途中拖拽该星球 → `endDrag` 后节点在迁移目标还是旧位（应：迁移继续，拖拽不取消迁移——§5.10 拖拽只改归属）；②迁移途中该星球被悬停 → 悬停锁定照常（迁移是半径/基础角插值，不碰 hoverScale）；③重建后迁移目标与重建位置一致（同一次 rankPlanets）；④每帧无新分配。
- [ ] **Step 3: 质量门 244 全绿 + 提交** `星图阶段3：星球迁移动画（轨道半径与相位 1.2s 插值，重建清迁移）`

### Task 3: 星团迁移 + 航线跟随（StarScene + routeParticles）

**Files:**
- Modify: `frontend/src/components/galaxy/scene/StarScene.ts`、`frontend/src/components/galaxy/scene/routeParticles.ts`

**Interfaces:**
- Consumes: Task 1 的 `clustersToMigrate`；`layoutStarMap` 的落位（新旧 rank 对应的位置）。
- Produces:
  - 星团迁移 = 星团 `group.position` 沿「旧位置 → 新位置」1.2 秒插值（直线滑过即可——设计只说「沿航线滑动」，航线本身就是直线）；星团的 `center`、`axis`、`orbits` 的缩放与 `screenPoints` 读 `group.position`，插值路径上全部自动生效。
  - **航线与微粒跟随**：迁移中每帧把该星团的航线 geometry 端点与 `routeParticles` 的 `route.to` 更新为新位置（`setRouteEndpoint(routeId, to)`——微粒的位置按进度重算，路径照旧「起点 × 进度」）。
  - 星团半径/热度变化不在这里处理（重建管）——迁移只挪位置。
  - **聚焦/锁定的星团迁移**：镜头目标点由 GalaxyView 的每帧 retarget（锁定）或聚焦监听（不触发——聚焦不因迁移飞）跟随；规范聚焦状态变了要不要飞？**裁定：不飞**——迁移是渐进的，镜头目标点跟着节点走（锁定）或原地看它滑走（聚焦），不做二次飞行。

- [ ] **Step 1: 实现**（星团位置插值 + `setRouteEndpoint`）。
- [ ] **Step 2: 自查**：①聚焦中的星团迁移——镜头不动、星团滑走、标注跟随；②锁定的星球所在星团迁移——星球跟着星团走、镜头跟着星球走（每帧 retarget 读节点世界坐标，自动成立）；③幽灵化的星团迁移（照常滑，透明度不变）；④迁移星团的星团名标注跟随（labelItems 按 cluster.center 投影——自动）。
- [ ] **Step 3: 质量门 + 提交** `星图阶段3：星团沿航线迁移与航线微粒跟随`

### Task 4: 触发链路（GalaxyView）+ 编辑对齐核对清单

**Files:**
- Modify: `frontend/src/components/galaxy/GalaxyView.vue`、`frontend/src/components/galaxy/scene/StarScene.ts`（迁移排队）

**Interfaces:**
- Consumes: Task 1–3 全部。
- Produces:
  - **触发链**：`recordVisit` 成功后（store 的 heat 更新触发 `statusKey` 无关——heat 不在 structureKey 里）——新加一个 watch：`websitesStore.websites` 的 heat 字段变化 → 去抖 0.5 秒 → 构造 before/after 输入（before 用上次排名的输入快照，after 用当前）→ `planetsToMigrate` / `clustersToMigrate` → 空闲（无悬停、无按住、无飞行）则立即 `scene.planetMigrations` / `clusterMigrations`；否则排队（`mergeMigrations` 合并），`idleSeconds 0.4` 无输入后执行。
  - **排队状态机**（StarScene 内）：`pendingMigrations` + `checkIdle()` 每帧看 `hover === null && activePointers.size === 0 && !rig.isFlying()`。
  - **打开页面不迁移**：`rebuild()` 路径不触发迁移（快照在 rebuild 后刷新）。
  - **编辑对齐核对清单**（§7 场景 5/6 在三维下的逐项核对——多数已工作，核对 + 补齐）：
    1. 编辑模式单击星球打开对话框 ✓（既有）；
    2. 编辑环显示 ✓（既有）；
    3. 拖星球换星团 ✓（阶段 1 已做、阶段 2 修复轮验证）——**补**：拖放成功后 store 更新触发 structureKey 重建，重建后星球出现在新星团（既有）；迁移机制不得与重建打架（Task 2 已保证）；
    4. 右键星球菜单（打开网站/备用链接/检测/编辑/删除）——逐项在浏览器核对；
    5. 右键星团菜单（添加网站/修改分类/删除分类）——逐项核对；
    6. 删除分类时聚焦中 → 清聚焦回全景（既有裁定）；
    7. 图例四色与场景状态色同源（Task 6 的 statusColors 已做）——核对图例的文字与场景表现一致；
    8. 悬停提示（名称 + 状态）在三维下 ✓（既有）。

- [ ] **Step 1: 实现触发链与排队。**
- [ ] **Step 2: 核对清单 8 项逐项在浏览器验（控制者做——Native 模式下也是控制者自己）**，记进台账。
- [ ] **Step 3: 质量门 + 提交** `星图阶段3：热度变化的迁移触发（10% 阈值、空闲排队）与编辑对齐核对`

### Task 5: 阶段 3 收尾（自查 + 浏览器验收）

**Files:** 无新改动（除非核对发现补齐项）

- [ ] **Step 1: 三道质量门。**
- [ ] **Step 2: 浏览器验收**（§7 场景 3 + Review Focus 全部）：
  1. 连续打开同一颗星球使它名次上升 → 它平滑迁到更内侧轨道（1.2s）；
  2. 悬停另一颗星球时触发迁移 → 迁移排队、松开 0.4s 后执行；
  3. 镜头飞行中触发迁移 → 同上；
  4. 星团热度变化（给它的星球点几下）→ 星团沿航线滑动、微粒跟着走；
  5. 迁移途中改名（重建）→ 无状态错乱；
  6. 10% 阈值：点一次（+1）不够互换的相邻星球不换；
  7. 编辑对齐清单 8 项（Task 4 Step 2）；
  8. 搜索/锁定/幽灵化在迁移中不回退（阶段 2 行为）。
- [ ] **Step 3: 台账记验收结果；无补齐项则本任务无提交。**

---

## Self-Review

1. **Spec 覆盖**：§5.7 的排名规则（Task 1）、迁移动画（Task 2/3）、排队（Task 4）、打开页面不过渡（Task 4 的快照刷新）；§5.10 / §7 场景 5/6（Task 4 清单）；§7 场景 3（Task 5）。
2. **Step 扫描**：每步可执行；实现细节（插值的 easeInOutCubic、节点字段）给了明确落点。
3. **类型一致**：`PlanetMigration` / `ClusterMigration` / `mergeMigrations` 在 Task 1 定义，Task 2/3/4 按名引用。
4. **Review Focus**：五条各有归属（Task 1 用例 1/5、Task 1 用例 2 + Task 4 排队、Task 2 自查 3、Task 3 自查 2、Task 1 用例 5）。
5. **比例**：比阶段 2 计划短（范围小：一个纯函数模块 + 两段插值 + 一个触发链 + 一份核对清单）。

## 留给实现者的

- 迁移插值的实现细节（节点字段的组织、最短弧插值的具体写法）。
- 排队状态机的落点（StarScene 内部 vs GalaxyView）。
- 星团迁移时星团名标注的跟随细节（自动跟随，无需额外处理——确认即可）。
