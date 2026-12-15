# GitHub 上传准备

本文只记录上传前的检查和命令；**不会自动推送**。当前交付基线为 `v1.18.0`（2026-12-15 交付收口，见 `CHANGELOG.md` 顶部）。最终交付目录：`C:\Users\33562\Desktop\personalproduct\三轮考核文件最终\最终`。默认分支以 `git branch --show-current` 的实际输出为准；历史 `factory-system-v1.9.0.zip` 不代表当前版。

## 1. 上传前必须确认

| 检查 | 命令/位置 | 期望 |
| --- | --- | --- |
| 工作区干净 | `git status --short` | 没有未提交文件 |
| 提交与标签 | `git log -1 --oneline`、`git tag --list` | 记录实际 commit；需要打标签时再创建 `v1.18.0`，不得把历史标签当当前基线 |
| 无运行数据 | `git ls-files` | 不出现 `data/`、`backups/`、`uploads/`、`node_modules/`、`dist/` |
| 无真实秘密 | 仓库搜索 `AUTH_PEPPER`、`auth-secret`、`C:\\Users` | 只有占位值或代码里的变量名 |
| 测试 | `npm run typecheck && npm run test && npm run build` | 重新执行并记录；交付收口记录为后端 82/82、E2E 5/5 |
| 演示数据 | `.env.example`、`backend/src/db/seed.ts` | 只有合成账号；密码仅用于本机演示 |
| 许可 | 仓库根目录 | 尚未添加 `LICENSE`；公开前由作者决定许可证 |

`.gitignore` 已忽略 `.env`、`data/`、`backups/`、`uploads/`、`node_modules/`、`backend/dist/`、`frontend/dist/`、测试运行产物和日志。它**不能**清除已经进入 Git 历史的文件，所以推送前仍要检查 `git ls-files`。

## 2. 建议的首次上传

先在 GitHub 网页创建空仓库，建议先选 **Private**，确认内容后再决定是否公开；不要勾选自动生成 README、`.gitignore` 或 LICENSE，避免和本地首次提交冲突。

```powershell
cd <你的本地项目目录>

# 1) 最后检查
npm run typecheck
npm run test
npm run build
git status --short
git log -1 --oneline
git tag --list

# 2) 打版本标签（如果还没有）
git tag -a v1.18.0 -m "厂序 FactoryFlow v1.18.0"

# 3) 关联远程；把 <你的账号>/<仓库名> 换成实际值
git remote add origin https://github.com/<你的账号>/<仓库名>.git

# 4) 使用 main（可选，但 GitHub 默认常用 main）
git branch -M main

# 5) 首次推送分支和标签
git push -u origin main
git push origin v1.18.0
```

如果远程已经存在且是空仓库，`git push -u origin main` 即可；如果远程有历史，先 `git fetch origin`、比较差异，不要直接强推。

## 3. 上传后验证

不要只看到 GitHub 页面有文件就认为完成。用一份新目录模拟接手者：

```powershell
git clone <你的仓库地址> factory-system-check
cd factory-system-check
npm ci
npm run setup
npm run build
npm start
```

然后访问 <http://127.0.0.1:8787>，用 `.env.example`/README 中的合成演示账号登录，新建一张订单并走一次到货，确认：

- 页面和 API 正常；
- 数据写入新生成的 `data/factory.db`；
- `data/`、`.env`、`node_modules/` 没有出现在仓库文件列表；
- GitHub Actions 的 `CI` 工作流为绿色。

## 4. 私有/公开与许可

- 仓库里的客户、员工、订单、附件都是合成数据，但**仍然建议先 Private**，确认没有误传本机路径、日志或截图后再公开。
- 当前根目录没有 `LICENSE`。如果没有明确选择许可证，默认保留所有权利；不要在没有授权的情况下宣称 MIT/Apache。
- 第三方依赖的许可证见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
- 不要在 Issue、Actions 日志或提交里写真实密码、令牌、数据库地址；`.env.example` 只放占位值。

## 5. 交付收口记录（2026-12-15）

- 交付目录：`C:\Users\33562\Desktop\personalproduct\三轮考核文件最终\最终`（源码 + 文档 + 测试证据；不含 `node_modules/`、`data/`、`backups/`、`test-results/`、构建产物与旧压缩包）。
- 本轮改动：登录页改为左右分栏并重做视觉效果与动效；修复玻璃浅色主题下标题被覆盖成深色；清理约 12 kB 失效登录样式；新增一键重启脚本与监听模式。
- 详细变更见 `CHANGELOG.md` 顶部「交付收口 — 2026-12-15」；登录页说明见 `docs/login-redesign.md`。
- 验证：前端 typecheck / build 通过；后端 **82/82**；E2E **5/5**；四套主题 × 明暗与 11 档宽度无横向溢出。
- 推送前仍需：`git status --short` 确认工作区、`git log -1 --oneline` 记录真实提交号、按第 1 节核对无运行数据与秘密。
- 实际推送结果（2026-12-15）：提交 `764f922` 已推送至 `origin/main`（`a467d5f..764f922`）。远程仓库：<https://github.com/13411800136/->
- F 扩展补全后：`main` 现为 `466ae3e`（`08f4f2c`、`466ae3e` 两次提交均已推送）；标签 `v1.18.0` 已指向该提交并推送（`0f18343` → `466ae3e`）。
- 尚未执行：GitHub Release（需网页或带 token 的 API）与 Pages 配置。

## 6. 历史实际结果（2026-11-14）

- 仓库：<https://github.com/13411800136/->
- 远程仓库原本只有占位 README（`5af57be`）；已合并两边历史并保留项目说明。
- 历史记录（v1.3.0）：`main` 曾推送提交 `3488e48`；`v1.3.0` 标签已推送。
- 历史 GitHub Actions：run #1（`5adf563`）与 run #2（`3488e48`）均为 **success**；v1.9.0 若推送，需重新查看本次 CI run。
- 仓库当前为 Public；根目录没有 `LICENSE`，公开状态由作者决定。
- 没有上传运行数据库、附件、`.env` 或 `.auth-secret`。
- E2E 未放入 CI（需要浏览器），仍按 README 在本机执行。
