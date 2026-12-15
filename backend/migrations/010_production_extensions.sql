-- 010 F 拓展：生产超量授权、任意顺序回流、工艺档案
-- 说明：新增列均带默认值或可空，历史任务按“未授权、非回流”处理。

ALTER TABLE production_orders ADD COLUMN overrun_authorized_by TEXT;
ALTER TABLE production_orders ADD COLUMN overrun_extra INTEGER NOT NULL DEFAULT 0;
ALTER TABLE production_orders ADD COLUMN overrun_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE production_orders ADD COLUMN is_reflow INTEGER NOT NULL DEFAULT 0;
ALTER TABLE production_orders ADD COLUMN reflow_reason TEXT NOT NULL DEFAULT '';

-- 工艺档案：每次工序参数留档，可追溯到人
CREATE TABLE IF NOT EXISTS process_records (
  id TEXT PRIMARY KEY,
  production_order_id TEXT NOT NULL REFERENCES production_orders(id) ON DELETE RESTRICT,
  process_name TEXT NOT NULL,
  parameters_json TEXT,
  operator_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_process_records_task ON process_records(production_order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_production_reflow ON production_orders(is_reflow, created_at);
