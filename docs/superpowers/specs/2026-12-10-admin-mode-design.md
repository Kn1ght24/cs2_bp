# CS2 In-House Hub — 管理员模式（Super Admin / 超级裁判导播台）设计规格

- **版本基线**：`v2.1.0` -> `v2.2.0`
- **日期**：2026-12-10
- **适用范围**：`server/` 权威状态机与 HTTP/Socket 接口、`src/` React + TypeScript 客户端界面、`tests/` 自动化测试

---

## 1. 目标与核心能力

为 CS2 5v5 内战平台引入服务端权威的 **管理员模式（Super Admin / 超级裁判导播台）**，支持凭管理员密钥解锁以下六大维度能力：

1. **身份形态与进房体验**
   - 服务端 Session 独立标记 `isAdmin: true`，不绑定特定房间；退房后管理员身份依然保留，支持跨房间调度或全局解散。
   - 凭管理员密钥进入房间时默认进入独立 **裁判席**（`admins` 列表），不占用 10 人参赛席位；支持一键在「裁判席 ↔ 参赛席」间切换。
   - 支持免房间密码、免房间锁限制空降任意房间；支持在房间内随时弹窗输入密钥提权并即时刷新现有 Socket 权限；同时支持退出管理员模式。
   - 权限凌驾普通房主（`isManager = isAdmin || isHost`），包含 v2.1.0 的 Pick'Em 与赛后战报管理，且任何非管理员无法移出或覆盖管理员。

2. **成员邀请与强制管理**
   - **真踢出与房间黑名单**：踢出成员时，服务端立即单播 `room:kicked`、清除被踢者 Session 房内授权、强制断开其所有 Socket，可选写入本房黑名单（按 `userId` + 不区分大小写昵称双重拦截）；支持在面板随时解封。
   - **分阶段安全策略**：
     - 大厅阶段（`!draft.started`）踢出队员时移除槽位并自动重组队长；
     - 选人/BP/总览阶段踢出队员时保留阵容卡片与比赛进度，仅解绑 `ownerUserId = null` 并断连，便于热替补无缝接手。
   - **席位调度与热替补**：观战席拉入参赛（大厅空位）、队员移入观战席、强制解绑错认领账号、**赛中热替补**（用观战席成员原地顶替场上掉线队员，完整保留选人与 BP 进度）、夺回/移交普通房主权。
   - **准入控制**：房间锁（阻止陌生人新进，老成员重连与管理员不受影响）、实时重置房间密码（scrypt 重新加盐哈希）、生成限时/限次免密直通邀请链接（可绑定未认领槽位）。

3. **队长与先手权深度控制**
   - 任意阶段支持管理员 **热移交队长袖标**（大厅直接指定；选人/BP 阶段将同队队员调至队长槽位 `0` 并更新 `captains[slot]` 与默认队名，保留全部进度）。
   - 支持管理员强制覆盖选人先手 / BP 先手或重抛硬币。

4. **选人（Draft）与地图 BP 精细干涉 & 分级重置**
   - **一键战术冻结 / 恢复**：冻结时自动暂停选人倒计时，拦截一切非管理员的选人/BP/选边操作，全房显示高亮冻结提示横幅。
   - **分级重置**：在原有的「重置整局（`match:reset`）」之外，新增「仅重置选人（`admin:resetDraftOnly`，保留 10 人与双队长）」和「仅重置 BP（`admin:resetVetoOnly`，保留 5v5 阵容与 Pick'Em）」。
   - **历史时间线精准回滚**：支持按操作历史列表回滚到选人任意步数（`admin:draftRollback`）或 BP 任意步数（`admin:vetoRollback`）。
   - **免重来直接改判**：选后互换 A/B 两队指定队员（`admin:draftSwapPlayers`）、直接改判已选地图 CT/T 选边（`admin:vetoOverrideSide`）、直接替换 Ban/Pick/Decider 地图（`admin:vetoReplaceMap`，若目标图已被占用则与另一位置安全互换确保 7 图无重）、手调选人倒计时秒数（`admin:setTimer`）。

5. **导播透明度与全局管控**
   - 全房置顶 **裁判公告横幅**（`adminControl.refereeBanner`）。
   - 房间级透明 **审计日志**（`auditLog`，最多保留最近 100 条），记录每次管理员强制操作，全房成员只读可查。
   - **全局房间控制台**：管理员可随时拉取所有活跃房间列表（房间号、标题、阶段、人数、在线数、锁定/冻结状态），支持一键空降进房或二次确认强制解散房间。

6. **管理员密钥与安全加固**
   - 环境变量 `ADMIN_KEY`（长度 >= 16 且非占位值）。本地开发写入 `.env`（已被 `.gitignore` 忽略）；未配置时非生产环境自动生成随机高熵临时密钥并在开发终端打印；生产环境未配置时默认安全关闭管理员模式。
   - 使用 `SHA-256` 定长摘要 + `crypto.timingSafeEqual` 恒定时间比对，避免长度与时序泄露；独立防爆破限流器（15 分钟最多 10 次）。
   - 所有管理写接口校验 CSRF Token，前端不缓存或持久化明文密钥，严禁通过 URL Query 传递 `adminKey`，坚持零内联脚本/样式兼容严格 CSP。

---

## 2. 权限与状态数据模型

### 2.1 会话与连接鉴权
- `req.session.isAdmin`: `boolean`（全局管理员会话标记）
- `req.session.auth`: `{ userId: string, roomId: string }`（单房入座身份）
- `socket.data.auth`: `{ userId: string, roomId: string, isAdmin: boolean }`
- 当 `POST /api/admin/auth` 或 `POST /api/admin/logout` 在房内触发时，服务端同步更新对应 `userId` 在当前房间内所有在线 Socket 的 `socket.data.auth.isAdmin`，并更新 `state.admins` 后广播房间状态。
- 当管理员执行 `POST /api/room/exit` 时，保留 `req.session.isAdmin === true`，仅清理 `req.session.auth`。

### 2.2 房间状态扩展字段（`PublicRoomState`）
- `admins`: `Array<{ userId, name, color, avatarUrl, online }>`
- `adminUserIds`: `string[]`
- `adminControl`:
  - `frozen`: `boolean`
  - `frozenReason`: `string`
  - `roomLocked`: `boolean`
  - `refereeBanner`: `string`
  - `bannedUsers`: `Array<{ id, userId, name, reason, bannedAt }>`
- `auditLog`: `Array<{ id, ts, actorUserId, actorName, action, detail }>`（最多 100 条，最新在前）

> 定向邀请记录 `record.invites`（`Map<token, { token, createdAt, expiresAt, maxUses, usedCount, targetPlayerId, createdByName }>`）仅保存在服务端房间内存结构中，绝不写入 `PublicRoomState`。

---

## 3. 接口与指令契约

### 3.1 HTTP API
- `GET /api/me`：补充返回 `isAdmin`、`adminEnabled`；恢复房间会话时校验未命中该房黑名单。
- `POST /api/admin/auth`（`adminAuthLimiter` + `requireCsrf`）：校验 `adminKey`，激活管理员会话；在房内则自动提权并写入审计日志。
- `POST /api/admin/logout`（`apiLimiter` + `requireCsrf`）：撤销管理员会话；在房内则同步降权。
- `POST /api/room/enter`（扩展）：支持可选 `adminKey`、`joinAsReferee`（管理员默认 `true`）、`inviteToken`。如提供非空 `adminKey` 但验证失败则直接返回 `403`（不静默降级）。
- `GET /api/admin/rooms`（`apiLimiter` + `requireAdmin`）：返回全部活跃房间摘要列表。
- `POST /api/admin/rooms/:roomId/close`（`apiLimiter` + `requireAdmin` + `requireCsrf`）：向房内全员广播 `room:kicked`、清除所有成员 `auth`、断开全部 Socket、停定时器并删除房间。
- `POST /api/admin/room/password`（`apiLimiter` + `requireAdmin` + `requireCsrf`）：重置当前房间的密码哈希并记录审计日志。
- `POST /api/admin/room/invite`（`apiLimiter` + `requireAdmin` + `requireCsrf`）：创建限时限次免密定向邀请令牌（可指定未认领槽位）。

### 3.2 Socket 指令（`room:action`）
所有 `admin:*` 指令严格校验 `isAdmin === true`，统一在 `server/adminActions.js` 中执行并记录 `auditLog`：
- 成员与准入：`admin:toggleSeat`、`admin:kickMember`、`admin:unbanMember`、`admin:moveToPlayer`、`admin:moveToSpectator`、`admin:unbindPlayer`、`admin:substitutePlayer`、`admin:transferHost`、`admin:toggleRoomLock`
- 队长与先手：`admin:setCaptain`、`admin:forceOrder`
- 流程控制与精细干涉：`admin:toggleFreeze`、`admin:setTimer`、`admin:draftRollback`、`admin:draftSwapPlayers`、`admin:resetDraftOnly`、`admin:vetoRollback`、`admin:vetoOverrideSide`、`admin:vetoReplaceMap`、`admin:resetVetoOnly`
- 导播信息：`admin:setBanner`

---

## 4. 服务端与前端模块划分

### 服务端
- `server/security.js`：补充 `resolveAdminKey`、`verifyAdminKey`、`sanitizeInviteToken`
- `server/adminActions.js`（新建）：纯函数处理全部 `admin:*` 状态变换、黑名单判定与审计日志记录
- `server/matchEngine.js`：引入 `isManager = isAdmin || isHost`、裁判席维护、冻结拦截与公开状态序列化
- `server/index.js`：管理员鉴权与房间管控 HTTP API、强踢断连与 Session 清理、Socket `isAdmin` 实时同步

### 前端
- `src/types/match.ts` & `src/constants/game.ts`：角色与权限辅助函数升级（`canManageRoom`、`computeMyRole`、`canActAsTeam`）
- `src/services/socket.ts` & `src/store/useMatchStore.ts`：新增 `room:kicked` 监听、管理员状态与全局房间操作 Action
- `src/features/login/LoginPage.tsx`：免密邀请提示与可折叠「管理员 / 裁判通道」
- `src/components/layout/TopBar.tsx` & `src/App.tsx`：管理员徽章、快捷提权按钮、全局冻结/公告横幅、审计日志入口
- `src/features/admin/`（新建）：
  - `AdminAuthModal.tsx`、`AuditLogModal.tsx`、`GlobalRoomsModal.tsx`
  - `AdminDrawer.tsx`、`AdminMembersTab.tsx`、`AdminMatchTab.tsx`、`AdminBroadcastTab.tsx`
- 页面适配：`LobbyPage`、`RosterGrid`、`MatchupBanner`、`DraftPage`、`DraftHeader`、`DraftTimer`、`PlayerPoolPanel`、`VetoPage`、`VetoHeader`、`SidePickBanner`、`MapPillarCard`、`SummaryPage`、`PickemPanel`、`PostmatchPanel`、`PlayerModal`、`ModalHost`

---

## 5. 安全与验收要求
- 运行 `npm run typecheck`、`npm run build`、`npm test` 全部通过（含新增 `tests/adminMode.test.js` 与 `dist/` 严格 CSP 验证）。
- 对全部新增文件执行 `run_security_scanner` 扫描与 `generate_security_audit_report` 安全审计，并在 `walkthrough.md` 输出审计报告。
- 按 `AGENTS.md` 与 `github-changelog-sync` 更新 `package.json`、`CHANGELOG.md`、`README.md`，核对暂存文件不含 `.env` 后提交并推送至 `origin/main`。
