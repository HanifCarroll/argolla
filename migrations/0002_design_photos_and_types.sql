CREATE TABLE IF NOT EXISTS design_photos (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_design_photos_design_order
  ON design_photos(design_id, sort_order ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS design_types (
  name TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
