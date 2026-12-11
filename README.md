# CS2 In-House Hub（CS2 内战组织平台 · 云端联机版）

http://120.55.85.184/

专为 CS2 5v5 内战打造的一站式云端实时组织平台，采用 **FACEIT 现代电竞平台风** 界面设计，支持开箱即用的邀请链接进房、真多人实时同步与防篡改服务端权威状态机：

1. **点击即用 · 个人档案记忆 + 自由切座**：进房前即可填写游戏 ID、5E ELO、擅长位置与头像（支持本地 PNG/JPEG/WebP 自动压缩裁剪或配色徽章），数据自动保存在本地浏览器，且已认领槽位的 ELO 仅可由选手本人修改；大厅提供 10 人参赛席与固定 6 槽位观众席，开选前可自由切换位置并支持「准备就绪」与房主全员点名。
2. **服务端权威联机与角色分工**：基于 Express Session + Socket.IO 的动作驱动同步模型，严格区分「超级裁判/管理员」、「房主/裁判」、「队长 A」、「队长 B」、「房间队员」与「观战席」操作权限；支持预导入名单认领、满员自动进观战席、断线刷新恢复与房主离房自动顺延。
3. **超级管理员与赛事导播台**：在 `.env` 配置 `ADMIN_KEY` 后，可通过登录页「管理员/裁判通道」免房密空降任意房间（默认落座不占 10+6 名额的独立裁判席，可随时一键切换参战），或点击顶栏钥匙图标房内提权；支持强踢断连与房间黑名单、观战调度与赛中热替补、生成限时免密直通邀请、热移交队长袖标、一键战术冻结、时间线回滚与单图改判、分级重置、全房置顶裁判公告、透明审计日志以及全局房间大盘控制台。
4. **5EPL 队长蛇形选人制**：支持自由指定双队长、3D 抛硬币（`crypto.randomInt`）决选人与 BP 先手、服务端统一驱动 30 秒倒计时，完整执行 `1-2-2-2-1` 蛇形选人、位置筛选并实时对比双队均分。
5. **Major BO3 / BO5 地图 BP 制**：支持在大厅切换 **BO3** 与 **BO5** 双赛制，内置 11 张 CS2 地图暗黑电竞氛围底图与 2026 现役七图池配置，配备 30 秒服务端倒计时（超时自动兜底）、逐图 CT/T 选边、决胜图拼刀/选边规则配置与一键导出赛程公告/JSON。
6. **1v1 单挑排位赛（瑞士轮 · 三舞台并行 · 分差挂钩排位分）**：大厅一键切入 `1V1 单挑` 模式后支持 **2~16 人弹性参赛**（免选人、固定单挑地图免 BP），按 ELO 种子或随机抽签开启瑞士轮并在 **STAGE 1 / 2 / 3** 三座并行舞台上自动防冲突顺位补入；支持房主直录与「选手自助报分 + 对手确认」、基于双方排位分差与局分分差倍率（`×0.75~×1.50`）全自动实时计算单挑排位分、候场/观战舞台押注、FF 判负/改分/退赛兜底、趣味荣誉头衔与文本/JSON 战报导出。
7. **观战席 Pick'Em 胜负竞猜**：5EPL 选人完成后开放胜负及系列赛比分（BO3 支持 `2-0`/`2-1`，BO5 支持 `3-0`/`3-1`/`3-2`）实时竞猜，独立展示观战席与全房支持率风向；房主可控制封盘或仅限观战席参与，赛果出炉后自动封盘并验票结算。
8. **赛后比分导出与 MVP 投票**：房主可逐图录入回合比分，系统自动判定 BO3 / BO5 总比分与冠军归属，支持全员/观战席参与赛后 MVP 投票，并可一键复制赛后战报文本或导出下载完整战报 JSON。
9. **纯前端音效提醒 & 零外部 CDN 安全加固**：内置 Web Audio 合成提示音（顶栏可一键静音）与轮到本人操作/待确认比分时的标签页标题闪烁提醒；采用 React + Vite + TypeScript + Tailwind CSS v4 构建，字体、图标与地图资源全本地打包；坚持零内联样式与脚本、房间密码 scrypt 加盐哈希、CSRF Token、请求限流与最严 CSP 安全响应头。

## 界面预览

### 01 · 进入房间
支持自定义玩家 ID 与头像、一键生成随机房号与密码，以及通过房间号/密码或邀请链接实时加入房间。

![进入房间](./docs/screenshots/01_login_desktop.png)

### 02 · 房间大厅
10 人参赛席位与 6 人观众席位自由切换、就绪点名、BO3/BO5 赛制切换、双队长指定、3D 抛硬币决选人与 BP 先手，支持一键复制邀请链接与自定义地图池。

![房间大厅与 10 人席位网格](./docs/screenshots/02_lobby_desktop.png)

### 03 · 5EPL 队长选人
严格遵循 `1-2-2-2-1` 蛇形选人轮次与 30 秒倒计时，支持按位置筛选队员并实时对比双队均分。

![5EPL 队长蛇形选人](./docs/screenshots/03_draft_desktop.png)

### 04 · Major BO3 / BO5 地图 BP
内置暗黑电竞氛围地图底图，支持 BO3（`Ban×2-Pick×2-Ban×2-Decider`）与 BO5（`Ban×2-Pick×4-Decider`）七图立柱流程、30 秒倒计时与逐图 CT/T 选边。

![Major BO5 地图 BP](./docs/screenshots/04_veto_done_desktop.png)

### 05 · 赛前对阵总览
清晰展示双队完整阵容、ELO 均分差与 BO5 五图赛程，支持一键复制赛程公告或导出 JSON。

![赛前对阵总览](./docs/screenshots/05_summary_desktop.png)

## 环境要求与本地运行

环境要求：`Node.js >= 20`（推荐 22 / 24）。

### 生产模式构建与启动

```bash
npm install
cp .env.example .env
# 编辑 .env，将 SESSION_SECRET 替换为至少 32 位的强随机字符串（如需启用管理员模式，一并配置 ADMIN_KEY）
npm run build
npm start
```

构建完成后访问 `http://127.0.0.1:3000`。

### 开发模式与测试

```bash
npm run dev    # 并发启动后端热重载 (3000) 与 Vite 前端热更新代理 (5173)
npm test       # 运行核心引擎、安全策略与集成校验
```

开发模式下可直接访问 Vite 服务 `http://127.0.0.1:5173`（已配置 `/api` 与 `/socket.io` 代理转发至本地后端）。

## 云端部署（阿里云 / Docker / PaaS）

本项目内置 `GET /healthz` 健康检查、阿里云 Ubuntu 一键部署脚本以及多阶段生产级 `Dockerfile`，可直接部署至阿里云 ECS / 轻量应用服务器、Render、Railway、Zeabur、Fly.io 或任何支持 Node.js / Docker 的云服务器。

### 阿里云 Ubuntu 一键部署（Node.js 22 + PM2 + Nginx）

适合 **中国内地阿里云 Ubuntu 22.04 / 24.04 LTS（或 Debian）** 服务器，脚本内置 `npmmirror` 国内加速源，自动完成 Node.js 22 安装、PM2 单实例守护与开机自启、Nginx WebSocket 反向代理及生产环境变量配置：

1. **放行阿里云安全组端口**：在阿里云控制台放行入方向 **`22`**（SSH）、**`80`**（HTTP）与 **`443`**（HTTPS，如启用域名）；无需对外放行 `3000`。
2. **首次纯 IP 一键部署**（暂无需域名，直接通过 `http://公网IP` 访问）：
   ```bash
   sudo apt update && sudo apt install -y git && sudo git clone https://github.com/Kn1ght24/cs2_bp.git /opt/cs2_bp && sudo bash /opt/cs2_bp/deploy/aliyun-ubuntu.sh
   ```
   > 首次部署会自动在 `/opt/cs2_bp/.env` 生成随机 `SESSION_SECRET` 与 `ADMIN_KEY`，并开启纯 IP 兼容模式（`COOKIE_SECURE=false`）。若不想开启超级管理员模式，可在命令末尾追加 `--no-admin`；海外服务器可追加 `--no-cn-mirror`。
3. **后续绑定域名并一键升级 HTTPS**（完成域名 A 记录解析后执行，原有密钥自动保留）：
   ```bash
   sudo bash /opt/cs2_bp/deploy/aliyun-ubuntu.sh --domain 你的域名 --email 你的邮箱
   ```
4. **后续拉取最新代码并更新上线**（建议在无对局时执行）：
   ```bash
   sudo bash /opt/cs2_bp/deploy/update.sh
   ```
5. **常用运维命令**：
   - 查看超级管理员密钥：`sudo grep '^ADMIN_KEY=' /opt/cs2_bp/.env`
   - 查看服务实时日志：`pm2 logs cs2-hub`
   - Nginx 参考模板：[deploy/nginx-cs2-hub.conf.example](./deploy/nginx-cs2-hub.conf.example) | PM2 配置：[deploy/ecosystem.config.cjs](./deploy/ecosystem.config.cjs)

### 必配生产环境变量

| 变量名 | 示例值 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | `production` | 开启生产安全模式（默认监听 `0.0.0.0`、开启 `__Host-` 与 `Secure` Cookie） |
| `SESSION_SECRET` | `64位随机hex` | **必填**，可用 `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` 生成 |
| `ADMIN_KEY` | `至少24位随机字符串` | **可选**，用于启用「超级裁判/管理员模式」；生产环境未配置或过弱时默认关闭管理员模式（开发模式未配置会自动生成临时密钥并输出至后端终端） |
| `PORT` | `3000` | 云平台通常自动注入 |
| `TRUST_PROXY` | `1` | 位于 HTTPS 反向代理后时保持为 `1`（`production` 下默认开启） |
| `COOKIE_SECURE` | `true` | 生产 HTTPS 默认开启；仅在无 HTTPS 的内网 HTTP 演示环境设为 `false` |

### Docker 部署示例

```bash
docker build -t cs2-inhouse-hub .
docker run -d \
  -p 3000:3000 \
  -e NODE_ENV=production \
  -e SESSION_SECRET="替换为你的强随机密钥" \
  --name cs2-hub \
  cs2-inhouse-hub
```

### Nginx 反向代理注意事项

由于使用了 Socket.IO 实时长连接且依赖单实例内存房间状态，若前挂载 Nginx / Caddy 反代：
1. 需正确透传 `Upgrade` / `Connection: upgrade` 请求头以及 `X-Forwarded-Proto`、`X-Forwarded-For`；
2. 当前版本房间与会话存储在单进程内存中，云平台请部署为**单实例（1 replica）**；若后续扩展多实例负载均衡，需为 Express Session 与 Socket.IO 接入 Redis。

## 更新日志

版本演进与详细变更记录请参阅 [CHANGELOG.md](./CHANGELOG.md)。
