# 功能状态表：R01-R27

版本：v1.18.0 / 2026-12-11
状态定义：**已验收**＝当前版本有真实执行证据；**已实现待验收**＝代码完成但未跑对应场景；**部分实现**＝只完成申报切片；**未实现**；**不适用**＝范围表明确允许或明确不启用。未执行不填“通过”。

## 1. M 必做逐项状态

| 需求 | 层级 | 状态 | 实现位置 | 验收证据 | 限制/说明 |
| --- | --- | --- | --- | --- | --- |
| R01 身份与会话 | M | **已验收** | `modules/auth/routes.ts`、`common/auth.ts`、`common/crypto.ts` | `auth.test.ts`、`master-session.test.ts`、E2E 五角色切换 | 管理员为单一 ADMIN 角色；账户生命周期增强为 F |
| R02 基础数据 | M + F | **已验收** | `modules/master/routes.ts`、`migrations/001_init.sql`、`012_part_suppliers.sql` | `master-session.test.ts`、`f-multi-supplier.test.ts` | 修改停用不破坏历史；无物理删除；配件可维护多供应商、参考价、交期与唯一默认供应商，采购自动带出 |
| R03 业务订单 | M | **已验收** | `modules/orders/routes.ts`、`orders/service.ts`、`modules/master/auto-create.ts` | `order-flow.test.ts`、`inline-master-qc-finance.test.ts`、E2E 建单 | 单产品；输入新客户/新配件可自动建档；v1.7 的撤回/删除单列为用户追加扩展，不计入 M |
| R04 采购 | M | **已验收** | `modules/purchases/routes.ts`、`modules/master/auto-create.ts` | `order-flow.test.ts`（一单一采购单、价格快照）、`inline-master-qc-finance.test.ts` | 单采购单/单配件；新供应商/新配件可现场建档；不自动分单 |
| R05 到货 | M | **已验收** | `modules/purchases/routes.ts` | `order-flow.test.ts`（幂等、超量、权限） | 一次/多次累计；M 演示一次到齐 |
| R06 电镀 | M | **不适用** | `orders/service.ts` 阶段投影；无电镀接口 | `order-flow.test.ts` 断言 `PLATING:NOT_APPLICABLE`；页面显示不适用 | 范围表明确 M 不启用；不生成伪事件 |
| R07 生产 | M + v1.2 + F | **已验收** | `modules/production/routes.ts` | `order-flow.test.ts`、`order-ops.test.ts`、`f-production-ext.test.ts`（超量授权/回流/工艺档案） | 多任务/多部门；超量需管理员授权（上限与原因）；任意顺序回流；工艺参数留档 |
| R08 单价开关 | M | **已验收** | `modules/production/routes.ts`、`serializeTask` | `order-flow.test.ts`（关闭无 unitPrice，开启后 1.20） | 仅该任务工艺价；其他成本不泄露 |
| R09 质检 | M + v1.4 + F | **已验收** | `modules/qc/routes.ts` | `order-flow.test.ts`、`inline-master-qc-finance.test.ts`、`f-qc-mixed.test.ts`（阈值/混合处置/返工关联） | 全检；整条处置保留，新增按数量混合处置（返工/报废拆分）；20% 阈值标记；返工任务关联原 QC 与原生产任务；PASS 仅管理员 |
| R10 包装 | M + F | **已验收** | `modules/packing/routes.ts` | `order-flow.test.ts`、`f-packing-shipment-analytics.test.ts` | 单产品；数量≤放行/应交；多批次编号与今日累计；十分钟内可撤销最近一批 |
| R11 发货 | M | **已验收** | `modules/shipping/routes.ts` | `order-flow.test.ts`（超发拒绝、足量完成） | 支持多次累计；M 一次发足 |
| R12 撤销/撤回/删除 | M + v1.2/v1.7 + F | **已验收** | `modules/cancellations/routes.ts`、`orders/routes.ts`、`packing/routes.ts`、`shipping/routes.ts` | `auth.test.ts`、`order-ops.test.ts`、`orders-withdraw-delete.test.ts`、`f-packing-shipment-analytics.test.ts` | 五类业务撤销仍 409；12h 待采购撤销；进行中撤回；软删除；**新增包装/发货记录十分钟内安全撤销**（仅最近一条，审计留痕） |
| R13 配件库存 | M | **已验收** | `modules/inventory/routes.ts` | `inventory.test.ts`（增减、非负、幂等、流水） | 手工调整；不自动扣库 |
| R14 成品库存 | M | **已验收** | `modules/inventory/routes.ts` | `inventory.test.ts`（唯一身份、首建并发、最终 2） | `productKey` 规范化；首次必须正向 |
| R15 利润 | M + v1.4 | **已验收** | `common/money.ts`、`orders/service.ts`、`modules/finance/routes.ts` | `money.test.ts`、`order-flow.test.ts`（878.00 / 70.24%）、`inline-master-qc-finance.test.ts` | 预计利润；新增订单流水页实时汇总；无电镀成本；非财务结算 |
| R16 时间线与状态 | M + F | **已验收** | `common/events.ts`、`orders/service.ts` | `order-flow.test.ts`（13 事件、9 阶段）、`f-packing-shipment-analytics.test.ts`（投影）、E2E 截图 | 直接 PATCH 状态 409；电镀 N/A；新增阶段投影：每段进入/离开时间、停留时长、瓶颈与返工次数 |
| R17 附件 | M + F | **已验收** | `modules/attachments/routes.ts` | `export-attachment.test.ts`、`f-extensions.test.ts`（PNG/伪装/越权）、`f-multilevel.test.ts`（软删除/多层级/清理） | PDF/PNG/JPG≤20MB；多层级（订单/采购单/生产任务）、软删除与按保留期清理已完成 |
| R18 导入 | M（不适用）+ F | **F 已验收** | `modules/imports/routes.ts`、`SettingsPage.tsx` | `f-import.test.ts` | M 仍不要求导入；F 提供客户/供应商/配件 xlsx 模板、逐行预览校验与事务确认导入 |
| R19 导出 | M + F | **已验收** | `modules/exports/routes.ts`、`modules/exports/reports.ts` | `export-attachment.test.ts`、`f-reports.test.ts`（四报表 × 三格式）、`audit-fixes.test.ts` | 订单/库存/采购/生产/质检/发货；xlsx、docx、pdf；导出历史含报表、格式与行数 |
| R20 通知 | M + F + v1.6/v1.19 | **已验收** | `common/events.ts`、`modules/notifications/routes.ts`、`reminders.ts`、`server.ts` 调度 | `order-flow.test.ts`、`notifications-dashboard.test.ts`、`notifications-archive.test.ts`、`f-multilevel.test.ts`（分类/补执行） | 关键事件通知；未读一致；分类（业务/交期/系统）筛选与分类未读计数；交期提醒每日去重 + 启动与定时间隔补执行 |
| R21 看板 | M + v1.4/v1.6 + F | **已验收** | `modules/dashboard/routes.ts`、`DashboardPage.tsx`、`FinancePage.tsx` | `notifications-dashboard.test.ts`、`f-packing-shipment-analytics.test.ts`（分析筛选） | 真实数据；归档单不计入；新增经营分析：时间范围/生产部门筛选、按期交付率、平均周期、不良率、区间利润、今日包装 |
| R22 异常闭环 | M + F | **已验收** | `modules/exceptions/routes.ts`、`ExceptionsPage.tsx`、`tablet/ExceptionsPage.tsx` | `notifications-dashboard.test.ts`（跨部门 404、受理/解决）、`audit-fixes.test.ts`（职责范围校验、上报人读结论）、`f-multilevel.test.ts`（分类/预计时间/超期） | 待处理/处理中/已解决；分类筛选；受理时可填预计处理时间并通知上报人，列表标记超期；上报人可读结论 |
| R23 审计 | M + F | **已验收** | `common/audit.ts`、`modules/audit/routes.ts` | `order-flow.test.ts`、`notifications-dashboard.test.ts`（脱敏/只读）、`f-account-audit.test.ts`（组合检索/导出/保留） | 关键写操作 + 失败；组合检索、CSV/XLSX 导出、保留策略与清理 |
| R24 重试与弱网 | M | **已验收** | `frontend/src/lib/api.ts`、`hooks.ts`、各表单 | `network-retry.spec.ts`（结果未知、草稿恢复、同键重试仅一单） | 持久待同步队列 F 未选做；本版本机草稿 |
| R25 可靠性 | M | **已验收** | `db/database.ts`、`common/idempotency.ts`、各 service | `inventory.test.ts`（两连接并发/同键并发）、`atomicity.test.ts`（中途失败回滚）、`audit-fixes.test.ts`（审计失败回滚、批量删除整批校验）、全部 82 测试 | 事务/约束/幂等/条件更新；测试见报告 |
| R26 环境交付 | M | **已验收** | `config.ts`、`migrate.ts`、`seed.ts`、`scripts/backup`、`scripts/restore` | 2026-12-08：`2026-12-10-clean-room-v1.17.0.log`（npm ci / typecheck / 82 测试 / build / 7 迁移 / seed / health 200 / login 200）、`2026-12-08-backup-v1.15.0.txt`、`2026-12-08-restore-v1.15.0.txt`（v1.17.0 未改迁移/数据库，备份恢复沿用 v1.15.0；v1.18.0 仅样式层变化，环境证据沿用 v1.17.0）（integrity ok；订单 6、明细 6、附件 0；恢复实例 health 200 / login 200；附件恢复沿用 `2026-12-07-restore-attachments-v1.13.0.txt`：1 个附件 SHA-256 校验通过、登录后下载 200、PDF 魔数 %PDF-；v1.15.1 为前端补丁，未改迁移/数据库，环境证据沿用 v1.15.0） | 单机；无远程部署；附件恢复已用合成 PDF 演练 |
| R27 AI 与文档 | M | **部分实现（文档修订完成；交付包复核待完成）** | PRD/README/AGENTS/CONSTRAINTS/docs/tasks/tests/交付说明 | 文档索引、追溯表、测试报告、AI 说明；API 合同及交付说明修订为 UTF-8 并对齐 v1.18.0 | 本轮修正历史版本标记与乱码；源码包净化与提交基线需交付时复核，不把历史环境验证称作 v1.18.0 重跑 |

## 1.14 v1.14.0 用户追加增强（非原 M）

| 能力 | 状态 | 实现位置 | 证据 |
| --- | --- | --- | --- |
| 界面外观迁入系统设置（四套风格 + 明暗） | **已验收** | `pages/admin/SettingsPage.tsx`、`app/ThemeContext.tsx`、`styles/theme-system.css` | 截图 `docs/ui-review-2026-12-07/settings-appearance-light/dark.png` |
| 订单流水月度/年度报表 | **已验收** | `modules/finance/routes.ts`、`pages/admin/FinancePage.tsx` | `order-flow.test.ts`（月度 12 / 年度 5、金额与合计一致）；截图 `finance-report-light.png` |
| 库存调整 -10/-1/+1/+10 快捷键 | **已验收** | `pages/admin/InventoryPage.tsx` | 浏览器实测 +10 → 1010、-1 → 1009；截图 `inventory-adjust-buttons-v2.png` |
| 订单流程线 / 九阶段条重做 | **已验收** | `components/ProcessRail.tsx`、`pages/admin/order/OrderPanels.tsx`、`styles/theme-system.css` | 截图 `process-rail-light/dark.png`、`order-stage-stepper-v2.png` |
| 动效规范与销售趋势平滑跟踪 | **已验收** | `styles/motion.css`、`components/DashboardCharts.tsx`、`docs/motion-guidelines.md` | 指针连续跟踪实测（guide x=128/288/448 连续变化）；截图 `sales-trend-hover.png`；E2E 5/5 |
| 流程线空阶段反馈 | **已验收** | `components/ProcessRail.tsx` | 目标阶段 0 单时提示；截图 `process-rail-shipping-toast.png`；E2E 5/5 |
| 风格切换颜色一致性 | **已验收** | `styles/theme-consistency.css` | 四套风格 × 明暗下的品牌图标、头像、外观卡、模式按钮均使用当前风格 token；截图 `settings-glass-dark-fixed.png`；E2E 5/5 |
| 暗色控件风格一致性 | **已验收** | `styles/theme-consistency.css` | 筛选框、次级按钮、页签、分页、查看已归档等跟随当前风格；玻璃/线框/蓝天暗色截图；E2E 5/5 |
| 流水报表范围与月份明细 | **已验收** | `pages/admin/FinancePage.tsx`、`modules/finance/routes.ts` | 月度近 3/6/12/24 月可选；点击月份打开明细弹窗；后端 `months` 查询；`order-flow.test.ts` 6 个月/封顶 36 断言 |
| 弹窗输入焦点与图表提示框遮挡修复 | **已验收** | `components/ui.tsx`、`styles/motion.css` | 弹窗连续输入 `second` 焦点保持；销售趋势提示框右边缘=图表右边缘，不再侵入右侧卡片；截图 `exception-modal-typing-fixed.png`、`sales-trend-tooltip-contain-fixed.png` |
| 工位线框外观替换（v1.18） | **已验收** | `styles/legacy-line.css`、`app/ThemeContext.tsx` | 深墨绿侧栏/纸张网格/安全橙/小圆角；E2E 5/5，功能未改 |
| v1.17 建单/采购/效率验证/密码/代报/附件 | **已验收** | `NewOrderPage.tsx`、`OrderActionModals.tsx`、`master/routes.ts`、`MasterDataPage.tsx`、`theme-consistency.css` | 新配件字段内输入并聚焦；采购默认最近价；效率验证标签；密码重置（不可查看明文）；代报红色；附件同色；typecheck/build/E2E 5/5 |

## 1.9 v1.9.0 用户追加增强（非原 M）

| 能力 | 状态 | 实现位置 | 证据 |
| --- | --- | --- | --- |
| 企业后台视觉重做（Ant/SAP/Linear/Carbon） | **已验收** | `styles/design.css`、`DESIGN.md` | 截图 80–93、`docs/design-direction.md` |
| ERP 资源计划风格看板（用户参考图） | **已验收** | `pages/admin/DashboardPage.tsx`、`styles/design.css` | 截图 `94-erp-dashboard.png`、`95-erp-dashboard-mobile.png` |
| 暖棉纸主题 + 昼夜自动/手动切换 | **已验收** | `app/ThemeContext.tsx`、`styles/design.css`、`AppShell.tsx` | 截图 `96-warm-dashboard.png`、`97-dark-dashboard.png`；顶栏“自动/白天/黑夜” |
| 订单流程线（可点击、当前演示身份同步） | **已验收** | `components/ProcessRail.tsx`、`AppShell.tsx` | 截图 `96-warm-dashboard.png`、`98-warm-orders.png` |
| 订单多选 + 批量删除/确认发货 | **已验收** | `OrdersPage.tsx`、`orders/routes.ts` | 截图 `98-warm-orders.png`；`audit-fixes.test.ts`（批量删除整批校验） |
| 移除按钮粒子与装饰特效 | **已验收** | `effects.css`、`EffectsLayer.tsx` 已删除 | `grep fx-` 无残留；截图对比 |
| 顶部全局搜索（管理员） | **已验收** | `app/GlobalSearch.tsx`、`modules/search/routes.ts` | `search.test.ts`、`global-search.spec.ts`、截图 84 |
| 现场角色搜索 + 工作台定位 | **已验收** | `search/routes.ts`、`GlobalSearch.tsx`、`OrderFocusBar.tsx` | `search.test.ts`（范围/部门隔离）、`global-search.spec.ts`、截图 101/102 |
| 搜索带入订单列表 | **已验收** | `OrdersPage.tsx`（`?keyword=`） | `global-search.spec.ts` |
| 黑夜模式深色表面与对比度 | **已验收** | `styles/design.css` | 截图 100；订单详情/按钮/状态标签/空状态暗色适配 |

## 1.8 v1.8.0 用户追加增强（非原 M）

| 能力 | 状态 | 实现位置 | 证据 |
| --- | --- | --- | --- |
| 通知删除（标记删除、不复发） | **已验收** | `notifications/routes.ts`、`006_notifications_soft_delete.sql` | `notifications-batch.test.ts`、截图 74/75 |
| 通知批量删除/批量已读 | **已验收** | `notifications/routes.ts`、`NotificationsPage.tsx` | `notifications-batch.test.ts`、截图 74 |
| 蓝天白墙主题 | 已被 v1.9 设计系统替代 | `styles/sky-theme.css`（已删除） | 截图 71/72/74/76/77 |
| 审计日志自然语言化 | **已验收** | `lib/audit-labels.ts`、`AuditPage.tsx` | 截图 76、`audit-labels` 单测（前端类型） |

## 1.7 v1.7.0 用户追加增强（非原 M）

| 能力 | 状态 | 实现位置 | 证据 |
| --- | --- | --- | --- |
| 现场异常受理/解决闭环 | **已验收** | `modules/exceptions/routes.ts`、`ExceptionsPage.tsx` | `notifications-dashboard.test.ts`、`orders-withdraw-delete.test.ts`、截图 60/61 |
| 订单撤回 | **已验收** | `orders/routes.ts`、`WithdrawOrderModal` | `orders-withdraw-delete.test.ts`、截图 62/63 |
| 订单删除（标记删除） | **已验收** | `orders/routes.ts`、`DeleteOrderModal` | `orders-withdraw-delete.test.ts`、截图 64 |
| 奶油玻璃主题与背景 | 已被 v1.9 设计系统替代 | `styles/rhine-glass.css`（已删除） | 截图 50/51/56/57/58 |

## 1.6 v1.6.0 用户追加增强（非原 M）

| 能力 | 状态 | 实现位置 | 证据 |
| --- | --- | --- | --- |
| Particular 风格粒子 + 统一 1.1s 特效 | 已被 v1.9 移除 | `EffectsLayer.tsx`、`effects.css`（已删除） | `tests/evidence/e2e/32-fx-particles.png`；动效记录 |
| 通知删除 / 清理已读 | **已验收** | `notifications/routes.ts`、`NotificationsPage.tsx` | `notifications-archive.test.ts`；`42-notification-delete.png` |
| 全部订单分页增强（页码/每页条数） | **已验收** | `OrdersPage.tsx` | `41-orders-pagination.png` |
| 按月归档已完成订单（xlsx/csv） | **已验收** | `archive/service.ts`、`archive/routes.ts` | `notifications-archive.test.ts`；`过去订单/2026-11-已完成订单.xlsx` |
| 归档后列表隐藏、可切换查看归档 | **已验收** | `orders/routes.ts`、迁移 004 | `45-archived-view.png` |

## 1.4 v1.4.0 用户追加增强（非原 M）

| 能力 | 状态 | 实现位置 | 证据 |
| --- | --- | --- | --- |
| 建单现场输入新客户/新配件并自动建档 | **已验收** | `modules/master/auto-create.ts`、`orders/routes.ts`、`NewOrderPage.tsx` | `inline-master-qc-finance.test.ts`；浏览器截图 |
| 采购现场输入新供应商/新采购配件 | **已验收** | `modules/master/auto-create.ts`、`purchases/routes.ts`、`OrderActionModals.tsx` | `inline-master-qc-finance.test.ts`；浏览器截图 |
| 质检不合格上报 + 管理员返工/报废处置 | **已验收** | `modules/qc/routes.ts`、`QcPage.tsx`、`OrderActionModals.tsx` | `order-flow.test.ts`、`inline-master-qc-finance.test.ts`；截图 |
| 返工补产容量与复检回路 | **已验收** | `production/routes.ts`、`qc/routes.ts`、`orders/service.ts` | 同上（10 件中 1 件不合格 → 补产 1 件 → 复检放行 10 件） |
| 订单流水页（实时成本与利润） | **已验收** | `modules/finance/routes.ts`、`FinancePage.tsx`、`DashboardPage.tsx` | `inline-master-qc-finance.test.ts`；流水截图；看板跳转 |

## 1.3 v1.3.0 F 切片

| 能力 | 状态 | 实现位置 | 证据 |
| --- | --- | --- | --- |
| 交期提醒（7 天/逾期，每日去重） | **已验收** | `notifications/reminders.ts` | `f-extensions.test.ts` |
| 附件 PNG/JPG 扩展 | **已验收** | `attachments/routes.ts`、`OrderPanels.tsx` | `f-extensions.test.ts`（PNG/伪装） |
| 库存台账 xlsx | **已验收** | `exports/routes.ts`、`InventoryPage.tsx` | `f-extensions.test.ts`（文件/鉴权） |

## 1.2 v1.2.0 用户追加增强（非原 M）

| 能力 | 状态 | 实现位置 | 证据 |
| --- | --- | --- | --- |
| 附件上限 20MB | **已验收** | `config.ts`、`OrderPanels.tsx` | 浏览器 6MB PDF 上传；原附件测试 |
| 多部门并行生产 | **已验收** | `production/routes.ts`、订单详情生产卡、`ProductionModal` | `order-ops.test.ts`；多部门截图 |
| 生产反馈完成即进历史 | **已验收** | 生产队列/历史查询、`ProductionPage.tsx` | 浏览器反馈历史截图 |
| 客户税号/地址选填 | **已验收** | `master/routes.ts`、`MasterDataPage.tsx`、迁移 003 | `order-ops.test.ts` |
| 12h 管理员撤销 | **已验收** | `orders/routes.ts`、`CancelOrderModal` | `order-ops.test.ts`；撤销截图 |
| 批量确认发货 | **已验收** | `orders/batch/confirm-shipment`、订单列表 | `order-ops.test.ts`；批量截图 |
| 部门管理入口 | **已验收** | `MasterDataPage.tsx` 部门页签 | 浏览器验证 |

## 1.1 v1.1.0 协作增强（非 R 编号）

| 能力 | 状态 | 实现位置 | 证据 |
| --- | --- | --- | --- |
| 退出登录二次确认 | **已验收** | `frontend/src/app/AppShell.tsx` | 浏览器：取消保持登录、确认后跳转登录 |
| “确认发货”文案统一 | **已验收** | 订单详情、包装/发货区、物流队列 | 浏览器截图 |
| 物流/品控/包装历史记录 | **已验收** | `shipping/routes.ts`、`qc/routes.ts`、`packing/routes.ts` 与页面页签 | `order-flow.test.ts`、物流历史截图 |
| 现场与管理员内部消息 | **已验收** | `modules/messages/routes.ts`、`pages/MessagesPage.tsx`、`002_internal_messages.sql` | `messages.test.ts`、消息截图 |
| 完整到货任务离开待办 | **已验收** | 物流队列 SQL 增加累计到货 < 采购量 | `order-flow.test.ts`、实际订单历史截图 |
| 基础数据字段名按实体区分 | **已验收** | `MasterDataPage.tsx` | 浏览器：客户名称/供应商名称/配件名称 |

## 2. F 选做与状态

本版按用户追加要求完成了低风险 F 切片（R01 会话撤销、R07 多部门、R09 返工/报废部分、R17 图片、R19 库存导出、R20 交期提醒、R22 异常闭环、R23 审计检索），其余明确未选做；未把 F 计入 M 完成度。

| 需求 | 是否选做 | 状态 | 已实现切片/边界 | 证据 |
| --- | --- | --- | --- | --- |
| R01 F 账户生命周期 | 是（含受控设备） | **已验收** | 停用/重置密码/角色变更均撤销旧会话；角色变更校验部门类别并保护最后一个管理员；可单独撤销某账号全部会话；受控设备：登记/撤销设备、未登记设备登录 403、撤销设备即时失效会话；全流程审计 | `master-session.test.ts`、`f-account-audit.test.ts`、`device-control.test.ts` |
| R07 F 多部门/分批反馈 | 是 | **已验收** | 多任务/多部门并行、逐任务反馈与质检；超量授权（管理员设上限与原因，未授权拒绝）；任意顺序回流并记录原因；工艺档案按任务留档 | `order-ops.test.ts`、`f-production-ext.test.ts` |
| R09 F 部分合格/返工/报废 | 是（兼容双模式） | **已验收** | 保留整条 PASS/REWORK/SCRAP；新增按数量混合处置（合格放行 + 返工/报废拆分）；20% 阈值自动标记并升级提醒；返工任务关联原 QC 与原生产任务；数量守恒校验；报废原因通过处置备注记录 | `order-flow.test.ts`、`inline-master-qc-finance.test.ts`、`f-qc-mixed.test.ts` |
| R10 F 多批次/今日累计 | 是 | **已验收** | 包装记录自动编号（`batch_no`）；`GET /packing/today` 按自然日汇总批次数、数量与涉及订单；订单详情显示“第 N 批” | `f-packing-shipment-analytics.test.ts` |
| R12 F 10 分钟撤销 | 是 | **已验收** | 到货、生产反馈、质检、包装、发货五类记录十分钟内可安全撤销：仅最近一条、写时间线与审计；状态不匹配（已进入下一阶段/已处置）或超时拒绝；发货撤销后订单回落到待发货 | `f-packing-shipment-analytics.test.ts`、`f-void-ext.test.ts` |
| R17 F 多类型/多层级/软删除 | 是 | **已验收** | 订单/采购单/生产任务三级附件；软删除（下载立即失效）+ 按保留期清理（`POST /attachments/cleanup`），元数据保留 `purged_at` | `f-multilevel.test.ts`、`export-attachment.test.ts` |
| R19 F 多报表/历史 | 是 | **已验收** | 采购/生产/质检/发货四张报表，支持 xlsx、docx、pdf；导出历史记录报表、格式、行数与操作者；非法格式明确 400 | `f-reports.test.ts` |
| R20 F 分类/交期提醒 | 是 | **已验收** | 分类筛选与分类未读计数；全部已读；7 天/逾期交期提醒每日去重；启动与定时间隔补执行（`REMINDER_INTERVAL_MINUTES`） | `f-multilevel.test.ts`、`notifications-*` |
| R21 F 高级筛选/指标 | 是 | **已验收** | `GET /dashboard/analytics`：时间范围 + 生产部门筛选；按期交付率、平均交付周期、不良率（返工/报废）、区间利润与毛利率、包装/发货量、部门产出；看板新增“经营分析”区 | `f-packing-shipment-analytics.test.ts` |
| R22 F 异常处理闭环 | 是 | **已验收** | 分类筛选；受理/解决填写结论；预计处理时间（受理时填写，可更新，超期标记）；通知上报人；审计留痕 | `f-multilevel.test.ts`、`notifications-dashboard.test.ts`、`audit-fixes.test.ts` |
| R23 F 审计管理增强 | 是 | **已验收** | 资源/结果/关键词/操作者/动作前缀/时间范围组合检索；前后值脱敏；CSV（BOM）与 XLSX 批量导出；保留策略查询与清理（≥30 天，清理留痕） | `f-account-audit.test.ts` |
| R16 F 阶段投影扩展 | 是 | **已验收** | `GET /orders/:id/stage-projection`：九阶段每段的进入/离开时间、停留时长、当前阶段、最耗时瓶颈、返工次数；订单详情新增“阶段耗时投影”卡片 | `f-packing-shipment-analytics.test.ts` |
| R18 F Excel 导入 | 是 | **已验收** | 客户/供应商/配件三类模板；上传预览逐行校验（必填、长度、编码规则、文件内重复、库内重复）；确认导入事务化、全有或全无、幂等与审计 | `f-import.test.ts` |
| R02 F 多供应商 | 是 | **已验收** | `part_suppliers` 表；`GET/PUT/DELETE /parts/:id/suppliers`；默认供应商唯一；采购未指定供应商时自动使用默认供应商与参考价，显式指定仍优先 | `f-multi-supplier.test.ts` |
| R03/R04/R05/R06/R08/R11/R13/R14/R15/R24/R25/R26/R27 的 F | 否 | 未选做 | 多产品、多采购、批次到货、电镀、部门范围、持久队列等尚未实现 | 不提供入口，避免空壳 |

## 3. 未执行/未验收清单

| 项 | 原因 | 现状 |
| --- | --- | --- |
| A05/A08/A09/A11/A13/A16/A17/A21/A25 等 F 场景 | 未选做对应 F | 不要求执行；未实现入口 |
| 多用户高并发压测 | 无生产规模数据；SQLite 单写者 | 不宣称指标；仅两连接并发正确性测试 |
| 远程 HTTPS/部署 | 本机交付 | README 明确本地验收；生产需另行配置 |
| 定时交期提醒/补执行 | F 未选做 | 无任务调度入口 |
| 跨浏览器矩阵 | 只验证 Edge/Chromium | 响应式在 1440/1024/390 检查；其他浏览器未宣称 |

## 4. 结论

- R01-R27 中适用 M **已验收**；R06、R18 按范围表 **不适用**；R12 为 M 边界并增加用户要求的 12h 撤销、进行中撤回与软删除；这些用户追加能力单列，不冒充原 M/F 范围。
- F 切片：R01/R07/R09/R17/R19/R20/R22/R23；其中 R09 明确为“部分实现”，边界见上表；未把 F 计入 M 完成度。
- 失败与修复历史保留在测试报告；没有删测试、放宽断言或关闭类型检查。本次后端测试 82/82、E2E 5/5。R26 已于 v1.14.0 重跑干净环境与备份恢复。
