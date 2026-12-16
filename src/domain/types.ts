import { Schema } from "effect";

export const QTY_SCALE = 1000;
export const COST_SCALE = 10_000;

export const MaterialCategorySchema = Schema.Literals([
  "chain",
  "pearl",
  "bead",
  "clasp",
  "finding",
  "wire",
  "charm",
  "packaging",
  "other",
]);
export type MaterialCategory = typeof MaterialCategorySchema.Type;

export const MATERIAL_CATEGORIES: ReadonlyArray<MaterialCategory> = [
  "chain",
  "pearl",
  "bead",
  "clasp",
  "finding",
  "wire",
  "charm",
  "packaging",
  "other",
];

export const MaterialUnitSchema = Schema.Literals(["pcs", "strand", "cm", "g"]);
export type MaterialUnit = typeof MaterialUnitSchema.Type;

export const MATERIAL_UNITS: ReadonlyArray<MaterialUnit> = [
  "pcs",
  "strand",
  "cm",
  "g",
];

export const DesignCategorySchema = Schema.String;
export type DesignCategory = typeof DesignCategorySchema.Type;

export const DESIGN_CATEGORIES: ReadonlyArray<string> = [
  "necklace",
  "bracelet",
  "earrings",
  "ring",
  "anklet",
  "charm",
  "other",
];

export const BUILT_IN_DESIGN_CATEGORY_LABELS: Readonly<Record<string, string>> =
  {
    necklace: "Collar",
    bracelet: "Pulsera",
    earrings: "Aros",
    ring: "Anillo",
    anklet: "Tobillera",
    charm: "Dije",
    other: "Otro",
  };

export const CUSTOM_DESIGN_CATEGORY_VALUE = "__custom__";
export const CUSTOM_SUPPLIER_VALUE = "__custom__";

export const formatDesignCategoryLabel = (category: string): string =>
  BUILT_IN_DESIGN_CATEGORY_LABELS[category] ?? category;

export const MAX_DESIGN_PHOTOS = 8;

export const ALLOWED_DESIGN_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const DesignPhotoSchema = Schema.Struct({
  id: Schema.String,
  designId: Schema.String,
  mimeType: Schema.String,
  sortOrder: Schema.Finite,
  url: Schema.String,
  createdAt: Schema.String,
});
export type DesignPhoto = typeof DesignPhotoSchema.Type;

export const DesignPhotoUploadSchema = Schema.Struct({
  mimeType: Schema.String,
  dataBase64: Schema.String,
});
export type DesignPhotoUpload = typeof DesignPhotoUploadSchema.Type;

export const StockMovementKindSchema = Schema.Literals([
  "initial",
  "purchase",
  "adjustment",
  "build",
  "build_void",
]);
export type StockMovementKind = typeof StockMovementKindSchema.Type;

export const BuildStatusSchema = Schema.Literals(["active", "voided"]);
export type BuildStatus = typeof BuildStatusSchema.Type;

export const VisionProviderSchema = Schema.Literals([
  "workers-ai",
  "gemini",
  "openai",
  "mock",
]);
export type VisionProvider = typeof VisionProviderSchema.Type;

export const BenchmarkStatusSchema = Schema.Literals([
  "verified",
  "estimate_only",
]);
export type BenchmarkStatus = typeof BenchmarkStatusSchema.Type;

export const MaterialSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  category: MaterialCategorySchema,
  supplierName: Schema.String,
  supplierCode: Schema.String,
  unit: MaterialUnitSchema,
  stockQtyMillis: Schema.Finite,
  lowStockThresholdMillis: Schema.Finite,
  currentUnitCostMicros: Schema.Finite,
  currency: Schema.String,
  notes: Schema.String,
  photoUrl: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  archivedAt: Schema.NullOr(Schema.String),
});
export type Material = typeof MaterialSchema.Type;

export const MaterialPriceHistorySchema = Schema.Struct({
  id: Schema.String,
  materialId: Schema.String,
  previousUnitCostMicros: Schema.Finite,
  newUnitCostMicros: Schema.Finite,
  quantityMillis: Schema.Finite,
  totalCostMicros: Schema.Finite,
  supplierName: Schema.String,
  notes: Schema.String,
  recordedAt: Schema.String,
});
export type MaterialPriceHistory = typeof MaterialPriceHistorySchema.Type;

export const StockMovementSchema = Schema.Struct({
  id: Schema.String,
  materialId: Schema.String,
  kind: StockMovementKindSchema,
  deltaQtyMillis: Schema.Finite,
  balanceAfterMillis: Schema.Finite,
  unitCostMicros: Schema.Finite,
  referenceId: Schema.NullOr(Schema.String),
  notes: Schema.String,
  createdAt: Schema.String,
});
export type StockMovement = typeof StockMovementSchema.Type;

export const RecipeLineSchema = Schema.Struct({
  designId: Schema.String,
  materialId: Schema.String,
  qtyPerUnitMillis: Schema.Finite,
  notes: Schema.String,
});
export type RecipeLine = typeof RecipeLineSchema.Type;

export const DesignSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  sku: Schema.String,
  category: DesignCategorySchema,
  wholesalePriceMicros: Schema.NullOr(Schema.Finite),
  retailPriceMicros: Schema.NullOr(Schema.Finite),
  notes: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  archivedAt: Schema.NullOr(Schema.String),
});
export type Design = typeof DesignSchema.Type;

export const DesignWithRecipeSchema = Schema.Struct({
  design: DesignSchema,
  recipe: Schema.Array(RecipeLineSchema),
  photos: Schema.Array(DesignPhotoSchema),
  unitCostMicros: Schema.Finite,
  canBuild: Schema.Finite,
});
export type DesignWithRecipe = typeof DesignWithRecipeSchema.Type;

export const BuildMaterialSnapshotSchema = Schema.Struct({
  buildId: Schema.String,
  materialId: Schema.String,
  materialName: Schema.String,
  unit: MaterialUnitSchema,
  qtyDeductedMillis: Schema.Finite,
  unitCostMicros: Schema.Finite,
});
export type BuildMaterialSnapshot = typeof BuildMaterialSnapshotSchema.Type;

export const BuildRecordSchema = Schema.Struct({
  id: Schema.String,
  designId: Schema.String,
  designName: Schema.String,
  quantityBuilt: Schema.Finite,
  totalCostMicros: Schema.Finite,
  status: BuildStatusSchema,
  notes: Schema.String,
  builtAt: Schema.String,
  voidedAt: Schema.NullOr(Schema.String),
  snapshots: Schema.Array(BuildMaterialSnapshotSchema),
});
export type BuildRecord = typeof BuildRecordSchema.Type;

export const VisionEstimateLineSchema = Schema.Struct({
  materialId: Schema.NullOr(Schema.String),
  materialName: Schema.String,
  unit: MaterialUnitSchema,
  estimatedQtyMillis: Schema.Finite,
  confidence: Schema.Finite,
  reasoning: Schema.String,
});
export type VisionEstimateLine = typeof VisionEstimateLineSchema.Type;

export const VisionEstimateResultSchema = Schema.Struct({
  provider: VisionProviderSchema,
  model: Schema.String,
  notes: Schema.String,
  lines: Schema.Array(VisionEstimateLineSchema),
});
export type VisionEstimateResult = typeof VisionEstimateResultSchema.Type;

export const VisionBenchmarkLineSchema = Schema.Struct({
  id: Schema.String,
  benchmarkId: Schema.String,
  materialId: Schema.NullOr(Schema.String),
  materialName: Schema.String,
  unit: MaterialUnitSchema,
  estimatedQtyMillis: Schema.Finite,
  actualQtyMillis: Schema.Finite,
  confidence: Schema.Finite,
  reasoning: Schema.String,
});
export type VisionBenchmarkLine = typeof VisionBenchmarkLineSchema.Type;

export const VisionBenchmarkRecordSchema = Schema.Struct({
  id: Schema.String,
  designId: Schema.NullOr(Schema.String),
  designName: Schema.String,
  provider: VisionProviderSchema,
  model: Schema.String,
  status: BenchmarkStatusSchema,
  overallExactMatchPct: Schema.NullOr(Schema.Finite),
  overallMapePct: Schema.NullOr(Schema.Finite),
  recallPct: Schema.NullOr(Schema.Finite),
  precisionPct: Schema.NullOr(Schema.Finite),
  estimatedCostMicros: Schema.Finite,
  actualCostMicros: Schema.Finite,
  notes: Schema.String,
  createdAt: Schema.String,
  lines: Schema.Array(VisionBenchmarkLineSchema),
});
export type VisionBenchmarkRecord = typeof VisionBenchmarkRecordSchema.Type;

export const VisionBenchmarkSummarySchema = Schema.Struct({
  totalBenchmarks: Schema.Finite,
  verifiedCount: Schema.Finite,
  avgExactMatchPct: Schema.NullOr(Schema.Finite),
  avgMapePct: Schema.NullOr(Schema.Finite),
  avgRecallPct: Schema.NullOr(Schema.Finite),
  avgPrecisionPct: Schema.NullOr(Schema.Finite),
});
export type VisionBenchmarkSummary = typeof VisionBenchmarkSummarySchema.Type;

export const DesignLineBreakdownSchema = Schema.Struct({
  materialId: Schema.String,
  materialName: Schema.String,
  supplierName: Schema.String,
  supplierCode: Schema.String,
  unit: MaterialUnitSchema,
  qtyPerUnitMillis: Schema.Finite,
  stockQtyMillis: Schema.Finite,
  unitCostMicros: Schema.Finite,
  lineCostMicros: Schema.Finite,
  maxUnitsFromMaterial: Schema.Finite,
  isBottleneck: Schema.Boolean,
});
export type DesignLineBreakdown = typeof DesignLineBreakdownSchema.Type;

export const DesignForecastSchema = Schema.Struct({
  designId: Schema.String,
  designName: Schema.String,
  sku: Schema.String,
  category: DesignCategorySchema,
  coverPhotoUrl: Schema.NullOr(Schema.String),
  recipeLineCount: Schema.Finite,
  canBuild: Schema.Finite,
  unitCostMicros: Schema.Finite,
  wholesalePriceMicros: Schema.NullOr(Schema.Finite),
  retailPriceMicros: Schema.NullOr(Schema.Finite),
  wholesaleMarginPct: Schema.NullOr(Schema.Finite),
  grossMarginPct: Schema.NullOr(Schema.Finite),
  bottleneckMaterialNames: Schema.Array(Schema.String),
  lines: Schema.Array(DesignLineBreakdownSchema),
});
export type DesignForecast = typeof DesignForecastSchema.Type;

export const BatchShortfallSchema = Schema.Struct({
  materialId: Schema.String,
  materialName: Schema.String,
  supplierName: Schema.String,
  supplierCode: Schema.String,
  unit: MaterialUnitSchema,
  requiredMillis: Schema.Finite,
  availableMillis: Schema.Finite,
  deficitMillis: Schema.Finite,
  estimatedRestockCostMicros: Schema.Finite,
});
export type BatchShortfall = typeof BatchShortfallSchema.Type;

export const BatchPlanResultSchema = Schema.Struct({
  canFulfillAll: Schema.Boolean,
  totalBuildCostMicros: Schema.Finite,
  totalEstimatedRestockCostMicros: Schema.Finite,
  shortfalls: Schema.Array(BatchShortfallSchema),
});
export type BatchPlanResult = typeof BatchPlanResultSchema.Type;

export const SessionUserSchema = Schema.Struct({
  email: Schema.String,
  displayName: Schema.String,
  expiresAt: Schema.String,
});
export type SessionUser = typeof SessionUserSchema.Type;

export const toQtyMillis = (qty: number): number => Math.round(qty * QTY_SCALE);

export const fromQtyMillis = (millis: number): number => millis / QTY_SCALE;

export const toCostMicros = (amount: number): number =>
  Math.round(amount * COST_SCALE);

export const fromCostMicros = (micros: number): number => micros / COST_SCALE;

export const computeLineCostMicros = (
  qtyMillis: number,
  unitCostMicros: number
): number => Math.round((qtyMillis * unitCostMicros) / QTY_SCALE);

const groupThousands = (intStr: string): string =>
  intStr.replaceAll(/\B(?=(?:\d{3})+(?!\d))/gu, ".");

const formatArgentineDecimal = (
  absValue: number,
  fractionDigits: number
): string => {
  const fixed = absValue.toFixed(fractionDigits);
  const dotIdx = fixed.indexOf(".");
  if (dotIdx === -1) return groupThousands(fixed);
  const intPart = groupThousands(fixed.slice(0, dotIdx));
  const fracPart = fixed.slice(dotIdx + 1);
  return `${intPart},${fracPart}`;
};

const UNIT_SHORT_LABELS: Record<MaterialUnit, string> = {
  pcs: "u.",
  strand: "tira",
  cm: "cm",
  g: "g",
};

export const formatUnitShort = (unit: MaterialUnit): string =>
  UNIT_SHORT_LABELS[unit];

export const formatQtyNumber = (millis: number): string => {
  const num = fromQtyMillis(millis);
  if (Number.isInteger(num)) {
    return groupThousands(String(num));
  }
  const trimmed = num.toFixed(2).replace(/\.?0+$/u, "");
  const parts = trimmed.split(".");
  const intStr = groupThousands(parts[0] ?? "0");
  return parts[1] ? `${intStr},${parts[1]}` : intStr;
};

export const formatQtyWithUnit = (
  millis: number,
  unit: MaterialUnit
): string => {
  if (unit === "strand") {
    const label = Math.abs(millis) === QTY_SCALE ? "tira" : "tiras";
    return `${formatQtyNumber(millis)} ${label}`;
  }
  return `${formatQtyNumber(millis)} ${formatUnitShort(unit)}`;
};

export const formatMoneyMicros = (micros: number): string => {
  const pesos = fromCostMicros(micros);
  const abs = Math.abs(pesos);
  const sign = pesos < 0 ? "-" : "";
  if (abs === 0) {
    return "$0";
  }
  if (abs < 0.01) {
    return `${sign}$${formatArgentineDecimal(abs, 4)}`;
  }
  const roundedWhole = Math.round(abs);
  if (Math.abs(abs - roundedWhole) < 0.0001) {
    return `${sign}$${groupThousands(String(roundedWhole))}`;
  }
  if (Math.round(abs * 100) !== Math.round(abs * 10_000) / 100) {
    return `${sign}$${formatArgentineDecimal(abs, 3)}`;
  }
  return `${sign}$${formatArgentineDecimal(abs, 2)}`;
};
