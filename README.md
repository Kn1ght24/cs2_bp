# CS2 In-House Hub（CS2 内战组织平台）

专为 CS2 5v5 内战打造的一站式赛事平台：
1. **房间号 + 密码进房**：首页自定义玩家 ID 与头像（支持本地上传或配色徽章），输入房间号与密码即可创建/加入房间。
2. **5EPL 队长选人制**：群内自由指定双队长，抛硬币决先手，执行 `1-2-2-2-1` 蛇形选人并实时统计队均分。
3. **Major 决赛 BO5 地图 BP 制**：内置 2026 现役七图池（Mirage、Dust II、Inferno、Nuke、Ancient、Anubis、Cache，支持自定义替换），完整执行 `Ban-Ban-Pick×4-Decider` 流程与逐图 CT/T 选边。

## 本地运行

```bash
npm install
cp .env.example .env
npm start
```

访问 `http://localhost:3000` 即可使用。

## 推送到 GitHub（https://github.com/Kn1ght24）

```bash
git init
git add .
git commit -m "feat: CS2 in-house platform with room auth, 5EPL draft & Major BO5 veto"
git branch -M main
git remote add origin https://github.com/Kn1ght24/cs2-inhouse-hub.git
git push -u origin main
```
