CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS materials (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  supplier_code TEXT NOT NULL,
  unit TEXT NOT NULL,
  stock_qty_millis INTEGER NOT NULL CHECK(stock_qty_millis >= 0),
  low_stock_threshold_millis INTEGER NOT NULL DEFAULT 0 CHECK(low_stock_threshold_millis >= 0),
  current_unit_cost_micros INTEGER NOT NULL DEFAULT 0 CHECK(current_unit_cost_micros >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS material_price_history (
  id TEXT PRIMARY KEY,
  material_id TEXT NOT NULL,
  previous_unit_cost_micros INTEGER NOT NULL,
  new_unit_cost_micros INTEGER NOT NULL,
  quantity_millis INTEGER NOT NULL,
  total_cost_micros INTEGER NOT NULL,
  supplier_name TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  material_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  delta_qty_millis INTEGER NOT NULL,
  balance_after_millis INTEGER NOT NULL,
  unit_cost_micros INTEGER NOT NULL,
  reference_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS designs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  retail_price_micros INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS recipe_lines (
  design_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  qty_per_unit_millis INTEGER NOT NULL CHECK(qty_per_unit_millis > 0),
  notes TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (design_id, material_id)
);

CREATE TABLE IF NOT EXISTS builds (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL,
  design_name TEXT NOT NULL,
  quantity_built INTEGER NOT NULL CHECK(quantity_built > 0),
  total_cost_micros INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT NOT NULL DEFAULT '',
  built_at TEXT NOT NULL,
  voided_at TEXT
);

CREATE TABLE IF NOT EXISTS build_material_snapshots (
  build_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  material_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  qty_deducted_millis INTEGER NOT NULL,
  unit_cost_micros INTEGER NOT NULL,
  PRIMARY KEY (build_id, material_id)
);

CREATE TABLE IF NOT EXISTS vision_benchmarks (
  id TEXT PRIMARY KEY,
  design_id TEXT,
  design_name TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL,
  overall_exact_match_pct REAL,
  overall_mape_pct REAL,
  recall_pct REAL,
  precision_pct REAL,
  estimated_cost_micros INTEGER NOT NULL DEFAULT 0,
  actual_cost_micros INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vision_benchmark_lines (
  id TEXT PRIMARY KEY,
  benchmark_id TEXT NOT NULL,
  material_id TEXT,
  material_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  estimated_qty_millis INTEGER NOT NULL,
  actual_qty_millis INTEGER NOT NULL,
  confidence REAL NOT NULL DEFAULT 0,
  reasoning TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_materials_supplier_code ON materials(supplier_code);
CREATE INDEX IF NOT EXISTS idx_materials_active_name ON materials(archived_at, name);
CREATE INDEX IF NOT EXISTS idx_price_history_material ON material_price_history(material_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_material ON stock_movements(material_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_designs_active_name ON designs(archived_at, name);
CREATE INDEX IF NOT EXISTS idx_builds_built_at ON builds(built_at DESC);
CREATE INDEX IF NOT EXISTS idx_vision_benchmarks_created ON vision_benchmarks(created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_void_once ON stock_movements(reference_id, material_id) WHERE kind = 'build_void';
