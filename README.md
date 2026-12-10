# CS2 In-House Hub（CS2 内战组织平台 · 云端联机版）

专为 CS2 5v5 内战打造的一站式云端实时组织平台，支持开箱即用的邀请链接进房、真多人同步与防篡改服务端权威状态机：

1. **点击即用 · 房号密码 + 邀请直达链接**：自定义玩家 ID 与头像（支持本地 PNG/JPEG/WebP 自动压缩裁剪或配色徽章），随机生成房间号与密码即可创建房间；好友点击 `/?room=房间号` 邀请链接输入密码即刻实时同步入座。
2. **服务端权威联机与角色分工**：基于 Express Session + Socket.IO 的动作驱动同步模型，严格区分「房主/裁判」、「队长 A」、「队长 B」、「房间队员」与「观战席」操作权限；支持预导入名单认领、满员自动进观战席、断线刷新恢复与房主离房自动顺延。
3. **5EPL 队长蛇形选人制**：群内自由指定双队长，真随机抛硬币（`crypto.randomInt`）决选人与 BP 先手，服务端统一驱动 30 秒选人倒计时，完整执行 `1-2-2-2-1` 蛇形选人并实时计算队均分。
4. **Major 决赛 BO5 地图 BP 制**：内置 2026 现役七图池（Mirage、Dust II、Inferno、Nuke、Ancient、Anubis、Cache，支持自定义从 11 张地图中替换），完整执行 `Ban-Ban-Pick×4-Decider` 流程、逐图 CT/T 选边、图 5 拼刀/选边配置与一键导出赛程公告/JSON。
5. **零外部 CDN & Web 安全加固**：纯原生 CSS（首屏秒开）、零 `innerHTML` 防 XSS、房间密码 scrypt 加盐哈希、CSRF Token、IP 与 Socket 限流、最严 CSP 安全响应头，以及闲置房间自动内存回收。

## 本地运行与测试

环境要求：`Node.js >= 20`（推荐 22 / 24）。

```bash
npm install
cp .env.example .env
# 编辑 .env，将 SESSION_SECRET 替换为至少 32 位的强随机字符串
npm start
```

开发热重载与自动化测试：

```bash
npm run dev   # 使用 node --watch 监听重启
npm test      # 运行单元测试与真多人端到端集成测试
```

本地默认监听 `http://127.0.0.1:3000`。

## 云端部署（Docker / PaaS）

本项目内置 `GET /healthz` 健康检查与生产级 `Dockerfile`，可直接部署至 Render、Railway、Zeabur、Fly.io 或任何支持 Node.js / Docker 的云服务器。

### 必配生产环境变量

| 变量名 | 示例值 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | `production` | 开启生产安全模式（默认监听 `0.0.0.0`、开启 `__Host-` 与 `Secure` Cookie） |
| `SESSION_SECRET` | `64位随机hex` | **必填**，可用 `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` 生成 |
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
