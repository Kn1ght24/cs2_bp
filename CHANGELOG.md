# 更新日志 (Changelog)

---

## [1.1.0] - 2026-12-10

### ✨ 新增功能
*   搭建 CS2 5v5 内战组织平台基础架构（Express + Socket.IO + express-session）。
*   支持房间号 + 密码准入机制，玩家可自定义 ID 与头像（支持本地图片上传与配色徽章）。
*   实现 5EPL 队长蛇形选人制：支持自由指定双队长、抛硬币决定先手、`1-2-2-2-1` 蛇形选人及实时队均分统计。
*   实现 Major 决赛 BO5 地图 BP 制：内置 2026 现役七图池（支持自定义替换），完整执行 `Ban-Ban-Pick×4-Decider` 流程与逐图 CT/T 选边。

### 📝 文档与协作配置
*   关联云端 GitHub 仓库 `https://github.com/Kn1ght24/cs2_bp` 为默认远端 `origin`。
*   新增 `AGENTS.md` 项目级开发同步规则与 `CHANGELOG.md` 更新日志体系，约定后续开发里程碑通过验证后持续同步至云端。
