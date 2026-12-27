ALTER TABLE designs
  ADD COLUMN local_stock_qty INTEGER NOT NULL DEFAULT 0 CHECK(local_stock_qty >= 0);

ALTER TABLE design_sales
  ADD COLUMN stock_source TEXT NOT NULL DEFAULT 'studio' CHECK(stock_source IN ('studio', 'local', 'commission'));

ALTER TABLE design_sales
  ADD COLUMN commission_id TEXT;

ALTER TABLE design_sales
  ADD COLUMN client_name TEXT NOT NULL DEFAULT '';

ALTER TABLE design_sales
  ADD COLUMN is_custom INTEGER NOT NULL DEFAULT 0 CHECK(is_custom IN (0, 1));

CREATE TABLE IF NOT EXISTS local_stock_transfers (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL,
  design_name TEXT NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('to_local', 'from_local')),
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  studio_balance_after INTEGER NOT NULL CHECK(studio_balance_after >= 0),
  local_balance_after INTEGER NOT NULL CHECK(local_balance_after >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS commissions (
  id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('catalog', 'custom')),
  design_id TEXT,
  title TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity > 0),
  unit_price_micros INTEGER NOT NULL CHECK(unit_price_micros >= 0),
  total_price_micros INTEGER NOT NULL CHECK(total_price_micros >= 0),
  estimated_cost_micros INTEGER NOT NULL DEFAULT 0 CHECK(estimated_cost_micros >= 0),
  built_cost_micros INTEGER CHECK(built_cost_micros IS NULL OR built_cost_micros >= 0),
  materials_deducted INTEGER NOT NULL DEFAULT 0 CHECK(materials_deducted IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'ready', 'delivered', 'cancelled')),
  sale_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  ready_at TEXT,
  delivered_at TEXT,
  cancelled_at TEXT
);

CREATE TABLE IF NOT EXISTS commission_materials (
  commission_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  material_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  qty_millis INTEGER NOT NULL CHECK(qty_millis > 0),
  unit_cost_micros INTEGER NOT NULL DEFAULT 0 CHECK(unit_cost_micros >= 0),
  PRIMARY KEY (commission_id, material_id)
);

CREATE TABLE IF NOT EXISTS shop_expenses (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  amount_micros INTEGER NOT NULL CHECK(amount_micros > 0),
  category TEXT NOT NULL DEFAULT 'packaging' CHECK(category IN ('packaging', 'shipping', 'local_fee', 'other')),
  notes TEXT NOT NULL DEFAULT '',
  incurred_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'voided')),
  voided_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_local_transfers_design
  ON local_stock_transfers(design_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commissions_status_created
  ON commissions(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shop_expenses_status_incurred
  ON shop_expenses(status, incurred_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_commission_build_once
  ON stock_movements(reference_id, material_id)
  WHERE kind = 'commission_build';

CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_commission_cancel_once
  ON stock_movements(reference_id, material_id)
  WHERE kind = 'commission_cancel';

CREATE UNIQUE INDEX IF NOT EXISTS idx_design_sales_active_commission_once
  ON design_sales(commission_id)
  WHERE commission_id IS NOT NULL AND status = 'active';
