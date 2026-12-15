# API 合同：厂序 FactoryFlow

版本：v1.18.0 / 2026-12-14（文档一致性修订；接口实现基线仍为 v1.18.0）  
前缀：`/api/v1`。成功响应为 `{ "data": ..., "requestId": "..." }`；失败响应为 `{ "error": { "code": "...", "message": "...", "details": ... }, "requestId": "..." }`。

本合同描述当前实现的 M 范围和已实现切片。它不是完整 F 功能的承诺；具体状态以 [功能状态表](feature-status.md) 为准。修改本合同涉及的接口、权限或数据后，应同步更新对应测试与状态记录。

## 1. 通用约定

| 项目 | 约定 |
| --- | --- |
| 认证 | 浏览器使用 HttpOnly 会话 Cookie `fx_session`；操作者只能从服务端会话取得。 |
| 角色 | `ADMIN`、`LOGISTICS`、`PRODUCTION`、`QC`、`PACKING`。生产任务还必须检查所属部门。 |
| 幂等 | 关键写操作使用 `Idempotency-Key`，8–128 位 `[A-Za-z0-9_-]`。作用域为 actor + operation + key；相同键同输入回放原结果，同键异输入返回 409。 |
| 日期 | `dueDate` 为 `YYYY-MM-DD` 的日期语义，按北京时间（`Asia/Shanghai`）处理；事件时间为 ISO8601。 |
| 金额 | 金额用整数分存储，接口金额输出两位小数字符串；禁止用二进制浮点进行关键金额计算。 |
| 空列表 | 返回真实查询结果；无记录时返回空数组，不用演示样例填充。 |
| 请求追踪 | 响应包含 `requestId`，写操作审计按请求关联；不向客户端返回 SQL、堆栈、令牌或本地绝对路径。 |

## 2. 认证、基础数据与订单

所有路径均相对 `/api/v1`。

| 方法/路径 | 权限 | 说明 |
| --- | --- | --- |
| `POST /auth/login` | 公开 | 用户名/密码登录，创建服务端会话；错误信息不泄露账号是否存在。 |
| `GET /auth/me` | 已认证 | 当前会话主体、角色和部门。 |
| `POST /auth/logout` | 已认证 | 撤销当前会话。 |
| `GET /auth/demo-accounts` | 公开，仅演示模式 | 返回启用账号及合成演示密码；生产模式禁用。 |
| `GET/POST /customers`、`PATCH /customers/:id` | ADMIN | 客户查增改/停用；历史订单快照不随基础数据改名。 |
| `GET/POST /suppliers`、`PATCH /suppliers/:id` | ADMIN | 供应商查增改/停用；被停用供应商不得新建采购引用。 |
| `GET/POST /parts`、`PATCH /parts/:id` | ADMIN | 配件查增改/停用；保留历史引用。 |
| `GET/POST /departments` | ADMIN | 部门查增；部门类别与已有关联必须由后端校验。 |
| `GET/POST /users`、`PATCH /users/:id` | ADMIN | 管理员工账号；密码只保存哈希，重置密码不能读取原密码。停用/重置密码使旧会话失效。 |
| `GET/POST /orders` | ADMIN | 订单列表/建单。M 为单产品；数量正整数、金额合法、交期为真实日期；编号由服务端生成。 |
| `GET /orders/:id` | ADMIN | 订单详情及有权字段。订单撤回/删除状态另见权限与状态文档。 |
| `GET /orders/:id/timeline` | ADMIN | 订单业务事件时间线。 |
| `GET /orders/:id/operation-summary` | ADMIN | 服务端计算数量、允许动作和业务摘要；前端不得仅根据文案推断动作。 |
| `GET /orders/:id/profit` | ADMIN | 预计利润与计算口径；不代表财务结算。 |、`POST /orders/:id/withdraw`、`DELETE /orders/:id` | ADMIN | 用户追加的受控订单撤销/撤回/标记删除，边界及守卫见状态与权限文档。 |
| `POST /orders/batch/confirm-shipment`、`POST /orders/batch/delete` | ADMIN | 用户追加批量操作；按实现逐单校验，失败策略见接口实现与测试。 |

## 3. 采购、现场流程与库存

| 方法/路径 | 权限 | 说明 |
| --- | --- | --- |
| `POST /orders/:id/purchase-orders` | ADMIN | M 一单一采购单、单配件；明确供应商、数量和采购价快照。 |
| `GET /orders/:id/purchase-orders` | ADMIN | 查询订单关联采购记录。 |
| `GET /purchase-orders/:id` | ADMIN | 查询采购单详情。 |
| `GET /orders/:id/arrivals` | ADMIN | 查询订单到货记录；物流登记由到货写接口完成。 |
| `POST /purchase-items/:id/arrivals` | LOGISTICS | 记录到货；同一次意图使用稳定幂等键，累计不得超过采购量。 |
| `POST /orders/:id/production-orders` | ADMIN/PRODUCTION（生产补产按实现） | 下发或补充生产任务；部门、人员、任务量及前置到货由后端校验。 |
| `GET /tablet/production/ready-orders`、`GET /tablet/production/my-tasks`、`GET /tablet/production/history` | PRODUCTION | 仅返回本部门待办/任务/历史；不得泄露采购价、销售价或利润。 |
| `POST /production-orders/:id/feedbacks` | PRODUCTION；管理员代报依实现入口 | 生产反馈；部门归属、任务状态、数量和幂等由后端检查。 |
| `GET /production-orders/:id`、`PATCH /production-orders/:id/price-visibility` | ADMIN | 查询任务/反馈历史并设置该任务单价可见开关。 |
| `POST /orders/:id/dispatch-qc` | ADMIN/PRODUCTION（当前路由守卫） | 按可用任务与订单前置条件下发质检。 |
| `GET /tablet/qc/queue`、`GET /tablet/qc/history` | QC | 获取有权质检任务和历史，不返回价格、成本或利润。 |
| `POST /production-orders/:id/qc-records` | QC | 录入检验；品控录入不等于管理员放行。 |
| `POST /qc-records/:id/decision` | ADMIN/QC（PASS 仅 ADMIN） | 质检处置；QC 可处理 REWORK/SCRAP，PASS 仅管理员；细分边界见状态表。 |
| `POST /orders/:id/dispatch-packing` | ADMIN/PACKING（当前路由守卫） | 质检放行后下发包装。 |
| `GET /tablet/packing/queue`、`GET /tablet/packing/history`、`POST /orders/:id/packing-records` | PACKING | 查询岗位队列/历史并登记包装；数量不得超过已放行且未包装数量。 |
| `POST /orders/:id/trigger-shipment` | ADMIN/LOGISTICS | 符合包装条件后允许发货。 |
| `GET /tablet/logistics/queue`、`GET /tablet/logistics/history`、`POST /orders/:id/shipments` | LOGISTICS | 查询岗位队列/历史并登记发货；不得超过已包装和应交剩余量。 |
| `GET /inventory/parts`、`POST /inventory/parts/adjust` | ADMIN | 配件库存查询与手动增减；非负、原因、幂等和流水一致性由后端保护。 |
| `GET /inventory/products`、`POST /inventory/products/adjust` | ADMIN | 成品库存查询与手动增减；稳定身份键唯一，首次创建和后续调整具备并发保护。 |
| `GET /inventory/parts/:id/logs`、`GET /inventory/products/:id/logs` | ADMIN | 查询配件/成品库存流水。 |

未选做的电镀、多产品、基础数据导入、10 分钟业务记录撤销、持久离线队列等，不应暴露空壳接口。订单撤回/删除等用户追加能力按 PRD、实现与状态表单独界定。

## 4. 附件、导出、通知、看板与审计

| 方法/路径 | 权限 | 说明 |
| --- | --- | --- |
| `POST /orders/:id/attachments` | ADMIN | 订单附件上传；白名单类型、文件大小、文件头、订单权限和存储键由后端校验。 |
| `GET /orders/:id/attachments`、`GET /attachments/:id/download` | ADMIN | 列出/下载附件；不得通过用户提供的路径读取文件。 |
| `GET /exports/orders.xlsx` | ADMIN | 导出真实订单列表数据；筛选与服务端订单列表口径一致。 |
| `GET /exports/inventory.xlsx` | ADMIN | 已实现的库存台账 xlsx 切片。其他格式/其他业务报表按 F 状态表，不默认承诺。 |
| `GET /exports/history` | ADMIN | 查看导出/归档相关历史视图；具体记录以服务实现为准。 |
| `GET /notifications`、`GET /notifications/unread-count` | ADMIN，按本人隔离 | 查询管理员本人通知与未读数。 |
| `POST /notifications/:id/read`、`POST /notifications/mark-all-read` | ADMIN，按本人隔离 | 标记管理员本人通知已读。 |
| `GET /dashboard/summary`、`/dashboard/order-stats`、`/dashboard/profit-stats` | ADMIN | 汇总必须来自真实业务记录；空集返回零/空，不造数据。 |
| `GET /dashboard/production-kanban`、`/dashboard/due-soon`、`/dashboard/inventory-overview` | ADMIN | 生产、临期和库存指标；业务日按北京时间。 |
| `POST /tablet/exceptions`、`GET /tablet/exceptions` | 已认证 | 按角色、部门、上报人和订单范围检查异常上报/查询；不改变订单数量或状态。 |
| `GET /exceptions`、`POST /exceptions/:id/acknowledge`、`POST /exceptions/:id/resolve` | ADMIN | 查询、受理、解决异常；写操作有审计，解决需记录结论。 |
| `GET /audit-logs` | ADMIN | 只读审计检索；不提供普通删除/修改入口。 |
| `GET /health`、`GET /ready` | 运行状态检查 | 不返回秘密；readiness 检查所需依赖。 |

## 5. 写操作通用错误语义

| HTTP 状态 | 常见错误码 | 说明 |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | 输入格式或业务字段不合法。 |
| 401 | `UNAUTHENTICATED` | 无效、缺失或已过期会话。 |
| 403 | `FORBIDDEN` | 角色不允许操作。 |
| 404 | `NOT_FOUND` | 资源不存在或按安全策略不暴露资源。 |
| 409 | `CONFLICT`、`INVALID_STATE`、`QUANTITY_EXCEEDED`、`STOCK_INSUFFICIENT`、`IDEMPOTENCY_CONFLICT` | 状态、数量、并发或重复意图冲突；失败不得留下部分成功数据。 |
| 413 | `FILE_TOO_LARGE` | 上传体积超限。 |
| 415 | `UNSUPPORTED_FILE_TYPE` | 文件类型不允许或内容不匹配。 |
| 429 | `RATE_LIMITED` | 触发登录等限流。 |
| 500 | `INTERNAL_ERROR` | 通用错误与 requestId；服务端日志保留受控诊断信息。 |

准确的参数 Schema、响应字段和端点细节以当前路由实现与相应测试为准；涉及接口变更时，应在这里补充具体请求/成功响应/失败响应示例并同步契约测试。测试场景索引见 [测试导航](../tests/README.md) 和 [验收报告](../tests/reports/2026-12-11-v1.18.0.md)。

客户和供应商基础数据由同一组注册器挂载 `GET/POST /customers`、`PATCH /customers/:id` 及相应 `/suppliers` 路径；各 GET 结果以 `{ data: { items: [...] }, requestId }` 返回。API 注册前缀在服务组装处统一添加 `/api/v1`。其他端点列表可对照 `backend/src/app.ts` 的路由注册及对应 `backend/src/modules/*/routes.ts`。
