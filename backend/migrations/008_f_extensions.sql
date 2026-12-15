-- 008 F 拓展：附件软删除与多层级、通知分类、异常预计处理时间
-- 说明：均为新增列与索引，不改动既有业务表结构，历史数据按默认值回填。

-- R17 附件：软删除 + 多层级归属
ALTER TABLE attachments ADD COLUMN owner_type TEXT NOT NULL DEFAULT 'ORDER';
ALTER TABLE attachments ADD COLUMN owner_id TEXT;
ALTER TABLE attachments ADD COLUMN deleted_at TEXT;
ALTER TABLE attachments ADD COLUMN deleted_by TEXT;
ALTER TABLE attachments ADD COLUMN purged_at TEXT;

UPDATE attachments SET owner_id = order_id WHERE owner_id IS NULL;
UPDATE attachments SET owner_type = 'ORDER' WHERE owner_type IS NULL OR owner_type = '';

CREATE INDEX IF NOT EXISTS idx_attachments_owner ON attachments(owner_type, owner_id, created_at);
CREATE INDEX IF NOT EXISTS idx_attachments_deleted ON attachments(deleted_at);
CREATE INDEX IF NOT EXISTS idx_attachments_purged ON attachments(purged_at);

-- R20 通知：分类（业务 / 交期 / 系统）
ALTER TABLE notifications ADD COLUMN category TEXT;

UPDATE notifications
SET category = CASE
  WHEN event_type = 'DUE_SOON' THEN 'DUE'
  WHEN event_type IN (
    'ORDER_CREATED', 'PURCHASE_CREATED', 'ARRIVAL_RECORDED',
    'PRODUCTION_DISPATCHED', 'PRODUCTION_FEEDBACK',
    'QC_DISPATCHED', 'QC_RECORDED', 'QC_PASSED', 'QC_REWORKED', 'QC_SCRAPPED',
    'PACKING_DISPATCHED', 'PACKING_RECORDED',
    'SHIPMENT_TRIGGERED', 'SHIPMENT_RECORDED', 'ORDER_COMPLETED',
    'EXCEPTION_REPORTED', 'EXCEPTION_ACKNOWLEDGED', 'EXCEPTION_RESOLVED'
  ) THEN 'BUSINESS'
  ELSE 'SYSTEM'
END;

CREATE INDEX IF NOT EXISTS idx_notifications_category
  ON notifications(recipient_id, category, created_at);

-- R22 异常：预计处理时间与分类检索
ALTER TABLE tablet_exceptions ADD COLUMN eta_at TEXT;

CREATE INDEX IF NOT EXISTS idx_exceptions_category
  ON tablet_exceptions(category, created_at);
