# CS2 In-House Hub v2.4.0 功能设计规范（1v1 单挑排位赛）

**日期**：2026-12-11  
**范围**：增设 `1V1` 单挑排位赛制（瑞士轮积分排位 + 2~16 人弹性参赛 + 固定地图免 BP + 三舞台并行调度 + 分差挂钩实时排位分 + 自助报分确认 + 舞台押注 + 趣味荣誉 + 多格式战报导出）。

---

## 1. 整体架构与模式隔离

### 1.1 统一赛制扩展（方案 A）
* `room.seriesFormat` 扩展为 `'BO3' | 'BO5' | '1V1'`；阶段枚举 `Phase` 扩展为 `'lobby' | 'draft' | 'veto' | 'duel' | 'summary'`。
* **人数上限与开赛锁解耦**：
  * 新增 `getMaxPlayers(state)`：`1V1` 返回 `16`，`BO3`/`BO5` 返回 `10`（`MAX_PLAYERS_1V1 = 16`、`MAX_PLAYERS = 10`）；观众席继续固定为 `MAX_SPECTATORS = 6`。
  * 新增 `isMatchStarted(state)`：`Boolean(state.draft?.started || state.duel?.started)`，统一用于锁席、锁 ELO、Ready Check、切座与管理员调席判定。
* **赛制切换约束**：
  * `BO3`/`BO5` → `1V1`：要求 `!state.draft.started && !state.veto.started`。
  * `1V1` → `BO3`/`BO5`：要求 `!state.duel.started` 且当前 `players.length <= 10`（超出时提示先将多余选手移入观战席或移除槽位）。
* **导航与大厅自适应**：
  * `1V1` 模式下顶栏导航精简为 `01 进入房间 → 02 单挑大厅 → 03 三舞台排位 → 04 赛果总览`，隐藏 `5EPL 选人` 与 `地图 BP`。
  * 大厅隐藏队长指派（`CAP A` / `CAP B`）与 7 图池弹窗按钮，替换为「1v1 单挑排位赛配置栏」；保留 6 槽位观众席自由切座与全员 Ready Check。

---

## 2. 瑞士轮配对与三舞台并行调度引擎（`server/duelEngine.js`）

### 2.1 开赛与配置项（`duel.config`）
* `fixedMapName`：固定单挑地图名称（默认 `aim_map`，提供 `aim_map` / `aim_redline` / `am_grass` / `de_mirage 中路` 等快捷预设及自定义文本，最长达 36 字符）。
* `ruleNote`：单局规则说明（默认 `MR8 (先拿9分)`，支持预设或自定义文本，最长达 48 字符）。
* `autoRounds` / `totalRounds`：开启 `autoRounds` 时按人数自动推荐 $\max(1, \min(7, \lceil \log_2 N \rceil))$ 轮，也可手动调整为 `1..7`（且不超过 `max(1, N - 1)`，最少 `2` 人开赛）。
* `seedingMode`：首轮配对策略——`'elo'`（按 5E ELO 降序折半种子配对 `i` vs `i + half`）或 `'random'`（使用 `crypto.randomInt` Fisher-Yates 洗牌随机配对）。
* `allowPlayerReport`：是否允许台上选手自助报分并等待对手确认（默认 `true`）。

### 2.2 瑞士轮配对算法
* 第 1 轮：依 `seedingMode` 生成初始对阵；若人数为奇数，最后顺位选手获得本轮 `BYE` 轮空（计 1 胜场，排位分 `+0`）。
* 第 2+ 轮：按当前活跃（`!withdrawn`）选手实时排位榜排序：
  * 若活跃人数为奇数，从排行榜底部向上优先挑选尚未轮空过的选手授予 `BYE`。
  * 剩余偶数名活跃选手采用**回溯无重复交手匹配**：按相邻排名顺位寻找未历史交手的对手（若整个瑞士轮后期不可避免出现重赛，则降级为最少历史重赛次数的贪心匹配），确保高胜场同分强强对话且绝不会陷入死循环。

### 2.3 三舞台自动装填与防冲突机制
* 固定 3 个并行舞台槽位（`STAGE 1` / `STAGE 2` / `STAGE 3`）。
* `fillOpenStages(duel)` 扫描当前未占用舞台号与当前正在 `live`/`pending_confirm` 对局中的全部选手 ID 集合，从当前轮 `status === 'queued'` 对局按 `orderInRound` 顺序将无选手冲突的对局装填到空舞台，设为 `status = 'live'`。
* 任一舞台确认赛果、判负、退回队列或选手退赛后，立即自动触发 `fillOpenStages` 顺位补入下一场无冲突对局；房主也可手动执行 `duel:assignStage` / `duel:unassignStage` 进行人工调度。

---

## 3. 分差挂钩实时单挑排位分与榜单规则

### 3.1 起始排位分与零和动态公式
* **起始分**：开赛（`duel:start`）时将所有参赛选手当前 5E ELO 锁定记录为 `startRating`。
* **全量权威重算（`recomputeDuelMetrics`）**：每次新赛果确认、比分修改、弃权判负或撤销赛果后，按 `completedSeq` 升序从各选手的 `startRating` 出发逐场重新演算，保证多舞台并打、修改历史比分及撤销操作下的排名与积分 100% 一致：
  * 期望胜率：$E_W = \frac{1}{1 + 10^{(R_L - R_W)/400}}$
  * 归一化分差比：$r = \frac{|S_1 - S_2|}{\max(S_1, S_2, 1)} \in (0, 1]$
  * 分差倍率：$m = \text{round2}(0.75 + 0.75 \times r) \in [0.75, 1.50]$
  * 本场排位分变动：$\Delta R = \text{clamp}\big(\text{round}(32 \times (1 - E_W) \times m),\ 4,\ 60\big)$
  * 胜者 `rating += delta`，败者 `rating = Math.max(100, rating - delta)`。
* **弃权（FF）与轮空（BYE）**：
  * 弃权判负比分记为 `0 : 0`（不污染双方净胜回合统计），采用固定保守分差倍率 `0.85` 结算胜负与排位分；
  * 轮空计 1 胜场及当前连胜 +1，排位分变动 `+0`，不计入 Buchholz 对手分。

### 3.2 排行榜优先级与荣誉头衔
* **排名排序优先级**：
  1. 胜场数 `wins`（降序）
  2. 净胜回合 `roundDiff`（降序）
  3. 对手分 `buchholz`（所有真实交手过的对手最终胜场数之和，降序）
  4. 当前实时排位分 `rating`（降序）
  5. 总得回合数 `roundsFor`（降序）
  6. 起始 5E ELO（降序）
* **赛后/实时趣味荣誉头衔**：
  * `单挑王`：榜首第 1 名选手；
  * `爆冷之王`：单场以更低（或相等）实时排位分击败更高排位分对手且分差倒挂最大的胜者（仅存在下克上时颁发）；
  * `连胜战神`：最长连胜（含当前连胜）最高的选手（至少 2 连胜）；
  * `净胜杀神`：累计净胜回合最高且 > 0 的选手；
  * `最焦灼对决`：双方总回合最高且分差最小的一场完整比拼（非弃权）。

---

## 4. 报分、突发状况兜底、押注与导出

### 4.1 报分流程与权限
* **房主 / 管理员**：随时通过 `duel:submitScore` 直接确认 `live` / `pending_confirm` 舞台赛果；对已结束场次可执行 `duel:editResult`（历史/本轮均支持改分重算）或 `duel:revertMatch`（撤销当前轮已结束对局重新排队上台）；支持 `duel:forfeit` 弃权判负及 `duel:withdrawPlayer` 标记选手中途退赛（若当前轮有未完赛对局，自动判该对局对手 `FF` 获胜并补位空舞台）。
* **选手自助报分 + 对手确认**：开启 `allowPlayerReport` 且流程未被裁判冻结时，台上任意一方选手可提交比分使对局进入 `pending_confirm`；对手方（且不能是提交者本人）可一键 `duel:confirmScore` 确认生效，双方或房主均可通过 `duel:disputeScore` 退回 `live` 重新核对。

### 4.2 单挑版舞台押注（Pick'Em）与多格式导出
* 房间成员可对正在进行的 `live` / `pending_confirm` 舞台对局执行 `duel:bet` 押注支持某一方（**严禁场上参赛本人对自己的对局押注**），赛果确认后自动统计「预言帝排行榜」。
* 扩展 `src/services/export.ts` 提供 `buildDuelReportText`（群战报纯文本）与 `buildDuelExportJson`（完整 JSON 档案下载与剪贴板复制）。

---

## 5. Socket 指令清单与测试矩阵
* 新增 Socket 指令：`duel:updateConfig`、`duel:start`、`duel:submitScore`、`duel:confirmScore`、`duel:disputeScore`、`duel:forfeit`、`duel:editResult`、`duel:revertMatch`、`duel:assignStage`、`duel:unassignStage`、`duel:nextRound`、`duel:finish`、`duel:reopen`、`duel:withdrawPlayer`、`duel:bet`。
* 验证覆盖：
  * 后端单元测试 `tests/duelEngine.test.js`：弹性 2~16 人、切制约束、瑞士轮防重赛配对、三舞台零冲突顺位调度、分差倍率与爆冷排位分重算、自助报分/异议、改分/撤销重算、中途退赛自动判负、舞台押注校验与荣誉计算；
  * 集成测试 `tests/server.integration.test.js`：HTTP 建房切 `1V1`、多玩家+观战进房、开赛、自助报分确认、押注、推进多轮、封盘总览及管理员 `/api/admin/rooms` 接口字段核验；
  * 严格 CSP 零内联脚本与样式检验及 `npm run build` / `npm test` 全绿通过。

---

## 6. v2.5.0 规则与可视化池子图修订
* **移除固定地图配置**：删除 `duel.config.fixedMapName` 与前端地图输入/导出项（保留旧 Payload 忽略兼容）。
* **单局规则切换为 `MR35 (先拿35分)`**：`DUEL_PRESET_RULES` 更新为以 `MR35 (先拿35分)` 为首选并调整三舞台输入框占位符至 `35`。
* **统一 `1000` 起始排位分 + 5E ELO 种子排序**：`DUEL_START_RATING = 1000` 作为全员同起跑线起始单挑分；开赛时锁定 5E ELO 至 `seedElo` 与 `seedRank`（1..N）专用于首轮折半交叉与并列破局；「爆冷之王」新增无实时分差时回退按 5E 种子分差逆袭的判定规则。
* **可视化可交互瑞士轮战绩池图**：引擎 `recomputeDuelMetrics` 构建每轮战绩分池（含 `poolKey`、`crossPool`、`poolTone` 及 `swissPools: { rounds, currentBuckets }`），前端由 `DuelSwissPoolDiagram.tsx` 在三舞台实时界面与赛果总览页渲染交互式分池、跨轮晋级轨迹追踪与舞台一键定位。

---

## 7. v2.6.0 每轮全对局同步并排开打与交互升级
* **动态全同步并发引擎**：`MAX_DUEL_STAGES = 8`，每轮非轮空对局一次性全部进入 `live` 同步开打（消除常驻候场队列）；`duel:assignStage` 支持 `1..8` 号台恢复，`duel:unassignStage` 作为单场临时暂停控制。
* **全生命周期对局卡片（`DuelStageCard.tsx`）**：每张卡片绑定本轮一条真实对局或 `BYE`，支持 `live / pending_confirm / completed / queued / bye` 原地状态演进；新增赛前期望胜率可视化条、点击选手名双向高亮追踪及已完赛卡片内「改分」/「撤销重打」即时操作。
* **全场并排交互控制台（`DuelPage.tsx`）**：集成轮次进度条、状态筛选（`全部 / 进行中 / 待确认 / 已完赛`）、战绩池筛选、`我的对局` 定位及「并排网格 / 单行横排」双视图模式，并与 `DuelSwissPoolDiagram` 实现双向选手高亮与平滑滚动卡片定位。
