# 项目开发与云端同步规范

本仓库对应云端 GitHub 仓库：`https://github.com/Kn1ght24/cs2_bp`（默认远端 `origin`，主分支 `main`）。在项目开发过程中，所有 Agent 会话均须遵循以下持续同步规则：

## 1. 阶段性开发自动同步流程（配合 `github-changelog-sync` 技能）
1. **验证优先**：每完成一个可独立验收的开发里程碑（新增功能、重构收尾、缺陷修复、部署配置变更）后，须先运行项目测试（如 `npm test`）确认通过；禁止将未完成或未通过校验的半成品推送到 `main`。
2. **更新日志归档**：在提交推送前，按照 `github-changelog-sync` 技能规范，在根目录 `CHANGELOG.md` 顶部追加本次变更条目（含版本号、日期及分类说明），保留全部历史记录，禁止覆盖整档。若目录结构、运行方式或文档索引变化，一并微调 `README.md`。
3. **精准暂存提交**：提交前运行 `git status` 检查变更列表；如工作区存在并行或未完成的改动，必须按文件路径精准 `git add`，禁止盲目 `git add .`。提交信息使用 Conventional Commits（纯更新日志同步使用 `docs: sync changelog for version X.Y.Z`）。
4. **立即推送并汇报**：执行 `git push origin main` 将代码与更新日志同步至云端仓库，并向用户汇报推送后的提交哈希、分支状态及新增的更新日志片段。

## 2. 安全与协作红线
- **严禁泄露敏感信息**：`.env`、密钥、凭据及本地日志文件严禁加入版本控制；每次提交前须核查 `git diff --cached --name-only`。
- **禁止破坏性覆盖**：日常开发同步禁止对 `main` 执行 `git push --force`；若远端存在新提交，应先 `git pull --rebase`（或安全合并）后再推送。
