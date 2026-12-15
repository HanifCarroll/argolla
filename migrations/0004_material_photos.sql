CREATE TABLE IF NOT EXISTS material_photos (
  id TEXT PRIMARY KEY,
  material_id TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_material_photos_material
  ON material_photos(material_id);
