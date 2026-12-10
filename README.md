# CS2 In-House Hub（CS2 内战组织平台）

专为 CS2 5v5 内战打造的一站式赛事平台：
1. **房间号 + 密码进房**：首页自定义玩家 ID 与头像（支持本地上传或配色徽章），输入房间号与密码即可创建/加入房间。
2. **5EPL 队长选人制**：群内自由指定双队长，抛硬币决先手，执行 `1-2-2-2-1` 蛇形选人并实时统计队均分。
3. **Major 决赛 BO5 地图 BP 制**：内置 2026 现役七图池（Mirage、Dust II、Inferno、Nuke、Ancient、Anubis、Cache，支持自定义替换），完整执行 `Ban-Ban-Pick×4-Decider` 流程与逐图 CT/T 选边。

## 项目文档

*   [CHANGELOG.md](./CHANGELOG.md)：版本更新日志与阶段性变更记录
*   [AGENTS.md](./AGENTS.md)：项目开发与云端同步规范

## 本地运行

```bash
npm install
cp .env.example .env
npm start
```

访问 `http://localhost:3000` 即可使用。

## 同步到 GitHub（[Kn1ght24/cs2_bp](https://github.com/Kn1ght24/cs2_bp)）

本项目已绑定默认远端 `origin`（`https://github.com/Kn1ght24/cs2_bp.git`），日常开发里程碑通过验证并更新 `CHANGELOG.md` 后可执行：

```bash
git status
git add <变更文件路径>
git commit -m "docs: sync changelog for version X.Y.Z"
git push origin main
```
