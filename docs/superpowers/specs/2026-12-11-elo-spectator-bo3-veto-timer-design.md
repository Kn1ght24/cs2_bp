# CS2 In-House Hub v2.3.0 功能设计规范

**日期**：2026-12-11
**范围**：选手 ELO 权限隔离、固定 6 槽位观众席与自由选座、大厅准备点名（Ready Check）、BO3/BO5 双赛制全链路适配、地图 BP 权威倒计时、纯前端 Web Audio 音效与标签页闪烁提醒。

---

## 1. 选手 ELO 严格归本人 & 首页直填本地记忆

### 1.1 权限边界
* **已认领槽位（`ownerUserId !== null`）**：仅该槽位**选手本人**（`actorUserId === target.ownerUserId`）可修改 ELO；房主与超级管理员均不可修改他人 ELO。
* **未认领占位槽（`ownerUserId === null`）**：房主或管理员可在添加/编辑占位槽时设置初始 ELO；玩家进房认领后，若选人尚未开始，直接同步本人填写的 ELO。
* **开选锁定**：一旦 `state.draft.started === true`，全员（含本人与管理员）锁定 ELO 不可修改，直至重置回大厅。
* **防批量覆盖**：`player:bulkImport` 保留已认领真实玩家时，若非房主本人槽位，强制保留其原 `elo`，禁止通过批量导入文本覆写他人 ELO。

### 1.2 首页直填与本地持久化
* `src/services/prefs.ts` 扩展 `elo`（500–4000，默认 `2000`）、`role`（默认 `ROLES[0]`）、`soundMuted`（默认 `false`）。
* `LoginPage.tsx` 提供 5E ELO 与擅长位置输入，随 `POST /api/room/enter` 传入后端并经 `clampElo` 与 `ROLES` 白名单清洗。

---

## 2. 固定 6 槽位观众席与开选前自由选座

### 2.1 容量与档案保留
* 常量：`MAX_PLAYERS = 10`，`MAX_SPECTATORS = 6`。
* 进房保持默认优先入参赛席（未开选且 `< 10`），满员或开选后进入观众席；当 `players === 10` 且 `spectators >= 6` 时，新普通访客被拒绝并返回满员提示。独立超级裁判席不占用 10+6 名额。
* `Spectator` 记录保存 `{ userId, name, color, avatarUrl, elo, role }`，在参赛席与观众席往返切换时不丢失 ELO、位置与头像。

### 2.2 `seat:switch` 状态流转
* 仅在 `!state.draft.started` 且未冻结时允许成员自主切换：
  * **参赛 → 观战**：校验 `spectators.length < 6`，迁入观众席并从参赛席移除；若原为队长 A/B，调用 `reconcileCaptains` 自动顺延队长并同步队名；保留 `hostUserId` 不变。
  * **观战 → 参赛**：校验 `players.length < 10`，迁入参赛席恢复原 `elo` / `role` / 头像，重置 `ready = false`；若缺队长 A/B 自动补位。
* 大厅 `RosterGrid.tsx` 底部固定渲染 6 格观众席卡片区（`X / 6`），支持本人一键互切与点击空位直入。

---

## 3. 大厅准备就绪（Ready Check）

* `Player` 新增 `ready: boolean`（默认 `false`，换座、改 ELO 或 `match:reset` 时重置为 `false`）。
* `player:toggleReady`：开选前参赛本人切换就绪状态。
* `lobby:readyCheck`：房主触发点名并更新 `room.readyCheckAt`，向未准备的在线队员触发音效与标题提醒。
* 房主点击「开启 5EPL 队长选人」时，若仍有已入座真人尚未准备，弹窗确认后仍可强制开局，兼顾仪式感与灵活性。

---

## 4. BO3 / BO5 双赛制全链路适配

* `room.seriesFormat` 支持 `'BO3' | 'BO5'`（默认 `'BO5'`），`veto.started` 前由房主或管理员通过 `room:updateMeta` 切换；切换时同步默认标题并清理不匹配的旧 Pick'Em 比分选项。
* **BO3 7 图池流程**（6 步 + Map 3 Decider）：
  `BAN 1 (A) → BAN 2 (B) → PICK MAP 1 (A选图/B选边) → PICK MAP 2 (B选图/A选边) → BAN 3 (A) → BAN 4 (B) → MAP 3 DECIDER`
  * 注：BO3 第 6 步是 `BAN 4`，必须在 `veto:map` 的 BAN 分支同步执行 `finalizeVetoIfComplete`。
* **BO5 7 图池流程**（6 步 + Map 5 Decider）：
  `BAN 1 (A) → BAN 2 (B) → PICK MAP 1..4 → MAP 5 DECIDER`
* Pick'Em、赛后决胜阈值（BO3 需 2 胜、BO5 需 3 胜）、总览地图卡布局、公告/JSON 导出与管理员干涉（回滚、改判选边 `1..pickCount`、换图）全部由 `getSeriesConfig(state)` 统一驱动。

---

## 5. 地图 BP 服务端权威倒计时

* `VetoState` 新增 `timerSec`（默认 `30`）与 `timerRunning`。
* `veto:start` 与 `admin:resetVetoOnly` 自动启动 30s 倒计时；每次 `veto:map` / `veto:side` 成功后重置 `timerSec = 30`。
* 房主支持 `veto:timerToggle` 暂停/继续；管理员冻结时自动暂停、解冻时自动恢复；`admin:setTimer` 支持按阶段/显式 `scope` 调整 `draft` 或 `veto` 倒计时（5–120s）。
* 超时自动兜底（使用 `crypto.randomInt`）：
  * 处于 `awaitingSide` 时随机自动选择 `CT` 或 `T`；
  * 处于选图/禁图步时从剩余可用地图中随机执行当前 `BAN` 或 `PICK`。
* `room:tick` 携带 `scope: 'draft' | 'veto'`，前端 `VetoTimer` 独立订阅切片渲染，避免整页重绘。

---

## 6. 纯前端 Web Audio 音效与标题闪烁

* `src/services/sound.ts` 纯本地 Web Audio API 合成 `readyPing`、`coinFlip`、`turnAlert`、`tickUrgent`、`banHammer`、`pickConfirm` 音效，零外部音频资源，完全兼容严格 CSP，顶栏提供全局静音开关。
* `src/hooks/useMatchNotifier.ts` 监听阶段轮次变化，在轮到本人选人、BP、选边或未准备点名时交替闪烁浏览器标签页标题，完成操作或离开阶段后自动恢复。
