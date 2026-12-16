-- 012 F 拓展：配件多供应商
-- 一个配件可对应多个供应商，记录参考单价、交期与默认供应商；
-- 采购建单时可直接使用默认供应商与参考价，仍允许临时改选。

CREATE TABLE IF NOT EXISTS part_suppliers (
  id TEXT PRIMARY KEY,
  part_id TEXT NOT NULL REFERENCES parts(id) ON DELETE RESTRICT,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  unit_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (unit_price_cents >= 0),
  lead_days INTEGER NOT NULL DEFAULT 0 CHECK (lead_days >= 0),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (part_id, supplier_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_part_suppliers_part ON part_suppliers(part_id, is_default DESC);
CREATE INDEX IF NOT EXISTS idx_part_suppliers_supplier ON part_suppliers(supplier_id);

-- 每个配件最多一个默认供应商
CREATE UNIQUE INDEX IF NOT EXISTS idx_part_suppliers_default
  ON part_suppliers(part_id) WHERE is_default = 1;
