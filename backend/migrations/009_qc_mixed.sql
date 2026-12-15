-- 009 F 拓展：质检混合处置（兼容整条模式）、20% 阈值、返工关联原单
-- 说明：新列均可空或带默认值，历史数据保持“整条处置”语义，不需要回填。

-- 混合处置：把不合格数量拆成返工与报废两部分；mixed_disposition = 1 表示已按数量处置
ALTER TABLE qc_records ADD COLUMN rework_qty INTEGER;
ALTER TABLE qc_records ADD COLUMN scrap_qty INTEGER;
ALTER TABLE qc_records ADD COLUMN mixed_disposition INTEGER NOT NULL DEFAULT 0;
ALTER TABLE qc_records ADD COLUMN threshold_exceeded INTEGER NOT NULL DEFAULT 0;

-- 返工任务关联：新任务由哪条质检记录、哪个原生产任务触发
ALTER TABLE production_orders ADD COLUMN source_qc_id TEXT;
ALTER TABLE production_orders ADD COLUMN source_production_order_id TEXT;

CREATE INDEX IF NOT EXISTS idx_qc_mixed ON qc_records(mixed_disposition, created_at);
CREATE INDEX IF NOT EXISTS idx_production_source_qc ON production_orders(source_qc_id);
