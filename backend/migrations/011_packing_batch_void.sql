-- 011 F 拓展：包装批次号与十分钟安全撤销
-- 说明：批次号用于“多批次”展示；撤销采用删除记录 + 审计快照 + 时间线留痕，
-- 因此不需要额外的软删除列，历史统计口径保持简单。

ALTER TABLE packing_records ADD COLUMN batch_no INTEGER NOT NULL DEFAULT 1;

-- 历史数据按订单内创建顺序回填批次号
UPDATE packing_records
SET batch_no = (
  SELECT COUNT(*)
  FROM packing_records p2
  WHERE p2.order_id = packing_records.order_id
    AND (p2.created_at < packing_records.created_at
         OR (p2.created_at = packing_records.created_at AND p2.id <= packing_records.id))
);

CREATE INDEX IF NOT EXISTS idx_packing_batch ON packing_records(order_id, batch_no);
