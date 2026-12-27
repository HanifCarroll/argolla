ALTER TABLE designs
  ADD COLUMN finished_stock_qty INTEGER NOT NULL DEFAULT 0 CHECK(finished_stock_qty >= 0);

ALTER TABLE builds
  ADD COLUMN finished_stock_added INTEGER NOT NULL DEFAULT 0 CHECK(finished_stock_added >= 0);

CREATE TABLE IF NOT EXISTS design_sales (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL,
  design_name TEXT NOT NULL,
  quantity_sold INTEGER NOT NULL CHECK(quantity_sold > 0),
  channel TEXT NOT NULL CHECK(channel IN ('direct', 'wholesale')),
  unit_price_micros INTEGER NOT NULL CHECK(unit_price_micros >= 0),
  total_revenue_micros INTEGER NOT NULL CHECK(total_revenue_micros >= 0),
  unit_cost_micros INTEGER NOT NULL CHECK(unit_cost_micros >= 0),
  total_cost_micros INTEGER NOT NULL CHECK(total_cost_micros >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'voided')),
  notes TEXT NOT NULL DEFAULT '',
  sold_at TEXT NOT NULL,
  voided_at TEXT
);

CREATE TABLE IF NOT EXISTS finished_stock_adjustments (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL,
  design_name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'manual' CHECK(kind IN ('manual', 'sale_void')),
  delta_qty INTEGER NOT NULL CHECK(delta_qty != 0),
  balance_after INTEGER NOT NULL CHECK(balance_after >= 0),
  reference_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_design_sales_sold_at
  ON design_sales(sold_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_design_sales_design_sold_at
  ON design_sales(design_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_design_sales_status_sold_at
  ON design_sales(status, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_finished_stock_adj_design
  ON finished_stock_adjustments(design_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_finished_stock_adj_sale_void_once
  ON finished_stock_adjustments(reference_id)
  WHERE kind = 'sale_void';
