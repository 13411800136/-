# 文档索引

版本：v1.18.0 / 2026-12-08
本目录与仓库根文档共同构成当前版本的设计合同。历史/失效内容不得混入当前入口；如后续替代，在此标注“已替代”。

| 文档 | 回答什么问题 | 状态 |
| --- | --- | --- |
| [../README.md](../README.md) | 别人如何安装、启动、演示、排错、备份恢复 | 当前 |
| [../PRD-factory.md](../PRD-factory.md) | 为谁解决什么问题、范围、页面、规则、取舍、验收 | 当前 |
| [../AGENTS.md](../AGENTS.md) | AI/协作者先读什么、允许改什么、如何验证 | 当前 |
| [../CONSTRAINTS.md](../CONSTRAINTS.md) | 哪些质量底线不可降低、在哪里执行 | 当前 |
| [architecture.md](architecture.md) | 模块边界、请求路径、事务/幂等/并发、静态文件 | 当前 |
| [design-direction.md](design-direction.md) | 视觉方向 brief、落地清单、独立评审与遗留问题 | 当前 |
| [login-redesign.md](login-redesign.md) | 登录页 GitHub 参考来源、设计规格、改动文件与验证证据 | 当前 |
| [motion-guidelines.md](motion-guidelines.md) | 动效 skill 来源、频率门、已应用动效、可访问性与维护约定 | 当前 |
| [api-contract.md](api-contract.md) | 方法路径、认证、Schema、错误、幂等、事务、示例 | 当前 |
| [data-dictionary.md](data-dictionary.md) | 表、字段、类型、约束、索引、关系、敏感性 | 当前 |
| [state-and-quantity.md](state-and-quantity.md) | 状态迁移、数量公式、动作守卫、金额/日期语义 | 当前 |
| [permissions.md](permissions.md) | 角色/对象/字段/文件权限与测试证据 | 当前 |
| [feature-status.md](feature-status.md) | R01-R27 的 M/F 状态、实现位置、证据、限制 | 当前 |
| [f-extension-summary.md](f-extension-summary.md) | 已选做 F 切片、边界、未选做项与提交口径 | 当前 |
| [答辩/01-答辩手册.md](答辩/01-答辩手册.md) | 答辩用：启动/重置、角色流程、F 清单、质量证据、15 分钟路线 | 当前 |
| [答辩/02-演示脚本.md](答辩/02-演示脚本.md) | 现场逐步操作、预期结果与兜底方案 | 当前 |
| [答辩/03-常见问答.md](答辩/03-常见问答.md) | 范围、架构、权限、工程、边界与应急的 Q&A | 当前 |
| [答辩/厂序-答辩文档.docx](答辩/厂序-答辩文档.docx) | 15 页 Word 版答辩文档（可直接打印/提交） | 当前 |
| [答辩/厂序-答辩文档-更新版.docx](答辩/厂序-答辩文档-更新版.docx) | 含 R01 受控设备与 R12 五类撤销、126 用例的最新版 | 当前 |
| [答辩/厂序-答辩-更新版.pptx](答辩/厂序-答辩-更新版.pptx) | 同步最新数字的 15 页幻灯片 | 当前 |
| [答辩/厂序-答辩.pdf](答辩/厂序-答辩.pdf) | 15 页答辩幻灯片（PDF 版，PPTX 同目录） | 当前 |
| [operations.md](operations.md) | 配置、健康、日志、迁移、备份恢复、回退、排错 | 当前 |
| [traceability.csv](traceability.csv) | 需求→实现→接口→表→测试→结果 | 当前 |
| [ai-collaboration.md](ai-collaboration.md) | AI 输入、判断、修改、失败与复测，本人贡献 | 当前 |
| [decisions/ADR-001-sqlite.md](decisions/ADR-001-sqlite.md) | 为什么 SQLite + 单进程 | 已接受 |
| [decisions/ADR-002-session-auth.md](decisions/ADR-002-session-auth.md) | 为什么 opaque session + scrypt | 已接受 |
| [decisions/ADR-003-scope.md](decisions/ADR-003-scope.md) | 为什么选这些 M 简化、不做哪些 F | 已接受 |
| [../tasks/plan.md](../tasks/plan.md) | 三至四周如何排期、依赖、风险、里程碑 | 当前 |
| [../tasks/todo.md](../tasks/todo.md) | 可执行任务、验收标准、实际结果 | 当前 |
| [../tasks/progress.md](../tasks/progress.md) | 当前摘要、阻塞、下一步 | 当前 |
| [../tests/README.md](../tests/README.md) | 测试入口、隔离、证据、未执行项 | 当前 |
| [../tests/reports/2026-12-08-v1.18.0.md](../tests/reports/2026-12-08-v1.18.0.md) | 当前版本（v1.18.0）动效规范与销售趋势平滑跟踪记录 | 当前 |
| [../tests/reports/2026-12-07-v1.13.1.md](../tests/reports/2026-12-07-v1.13.1.md) | v1.13.1 账号菜单入口验证 | 历史 |
| [../tests/reports/2026-12-01-v1.9.0.md](../tests/reports/2026-12-01-v1.9.0.md) | 历史修复版收口记录，不代表当前版本 | 历史 |
| [../tests/reports/2026-11-03-acceptance.md](../tests/reports/2026-11-03-acceptance.md) | 历史 v1.3.0 的 A01-A35 对照，不代表当前版本 | 历史 |
| [../tests/reports/2026-11-09-github-readiness.md](../tests/reports/2026-11-09-github-readiness.md) | 干净安装、备份恢复、GitHub 上传前检查 | 历史 |
| [../GITHUB.md](../GITHUB.md) | GitHub 上传前检查、远程命令、上传后验证 | 当前 |
| [../SECURITY.md](../SECURITY.md) | 禁止提交内容、演示凭据边界、安全问题报告 | 当前 |
| [../THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md) | 直接依赖与许可证 | 当前 |

文档维护规则：

- 改接口/表/状态/权限时，同步更新对应合同与测试；不能只改代码。
- “已实现”不等于“已验收”；证据只认当前版本实际执行。
- 历史失败记录追加保留，不覆盖；被替代的设计放 `archive/` 并标明原因（本版暂无）。
- 路径、命令、端口必须与 README 和源码一致；不能写不存在的脚本。
