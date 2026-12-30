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
export const MAX_NAME_LEN = 120;
export const MAX_CODE_LEN = 80;
export const MAX_NOTES_LEN = 500;
export const MAX_DESIGN_TYPE_LEN = 60;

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
  "commission_build",
  "commission_cancel",
]);
export type StockMovementKind = typeof StockMovementKindSchema.Type;

export const BuildStatusSchema = Schema.Literals(["active", "voided"]);
export type BuildStatus = typeof BuildStatusSchema.Type;

export const SaleChannelSchema = Schema.Literals(["direct", "wholesale"]);
export type SaleChannel = typeof SaleChannelSchema.Type;

export const SaleStatusSchema = Schema.Literals(["active", "voided"]);
export type SaleStatus = typeof SaleStatusSchema.Type;

export const SaleStockSourceSchema = Schema.Literals([
  "studio",
  "local",
  "commission",
]);
export type SaleStockSource = typeof SaleStockSourceSchema.Type;

export const LocalTransferDirectionSchema = Schema.Literals([
  "to_local",
  "from_local",
]);
export type LocalTransferDirection = typeof LocalTransferDirectionSchema.Type;

export const CommissionKindSchema = Schema.Literals(["catalog", "custom"]);
export type CommissionKind = typeof CommissionKindSchema.Type;

export const CommissionStatusSchema = Schema.Literals([
  "pending",
  "ready",
  "delivered",
  "cancelled",
]);
export type CommissionStatus = typeof CommissionStatusSchema.Type;

export const ShopExpenseCategorySchema = Schema.Literals([
  "packaging",
  "shipping",
  "local_fee",
  "other",
]);
export type ShopExpenseCategory = typeof ShopExpenseCategorySchema.Type;

export const SHOP_EXPENSE_CATEGORY_LABELS: Readonly<
  Record<ShopExpenseCategory, string>
> = {
  packaging: "Bolsas y packaging",
  shipping: "Envíos",
  local_fee: "Comisión / local",
  other: "Otro gasto",
};

export const FinishedStockAdjustmentKindSchema = Schema.Literals([
  "manual",
  "sale_void",
]);
export type FinishedStockAdjustmentKind =
  typeof FinishedStockAdjustmentKindSchema.Type;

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
  finishedStockQty: Schema.Finite,
  localStockQty: Schema.Finite,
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
  finishedStockAdded: Schema.Finite,
  totalCostMicros: Schema.Finite,
  status: BuildStatusSchema,
  notes: Schema.String,
  builtAt: Schema.String,
  voidedAt: Schema.NullOr(Schema.String),
  snapshots: Schema.Array(BuildMaterialSnapshotSchema),
});
export type BuildRecord = typeof BuildRecordSchema.Type;

export const SaleRecordSchema = Schema.Struct({
  id: Schema.String,
  designId: Schema.String,
  designName: Schema.String,
  quantitySold: Schema.Finite,
  channel: SaleChannelSchema,
  stockSource: SaleStockSourceSchema,
  commissionId: Schema.NullOr(Schema.String),
  clientName: Schema.String,
  isCustom: Schema.Boolean,
  unitPriceMicros: Schema.Finite,
  totalRevenueMicros: Schema.Finite,
  unitCostMicros: Schema.Finite,
  totalCostMicros: Schema.Finite,
  status: SaleStatusSchema,
  notes: Schema.String,
  soldAt: Schema.String,
  voidedAt: Schema.NullOr(Schema.String),
});
export type SaleRecord = typeof SaleRecordSchema.Type;

export const FinishedStockAdjustmentSchema = Schema.Struct({
  id: Schema.String,
  designId: Schema.String,
  designName: Schema.String,
  kind: FinishedStockAdjustmentKindSchema,
  deltaQty: Schema.Finite,
  balanceAfter: Schema.Finite,
  referenceId: Schema.NullOr(Schema.String),
  notes: Schema.String,
  createdAt: Schema.String,
});
export type FinishedStockAdjustment = typeof FinishedStockAdjustmentSchema.Type;

export const SalesMonthlyRollupSchema = Schema.Struct({
  monthKey: Schema.String,
  channel: SaleChannelSchema,
  saleCount: Schema.Finite,
  unitsSold: Schema.Finite,
  revenueMicros: Schema.Finite,
  costMicros: Schema.Finite,
});
export type SalesMonthlyRollup = typeof SalesMonthlyRollupSchema.Type;

export const DesignSalesTotalSchema = Schema.Struct({
  designId: Schema.String,
  soldQty: Schema.Finite,
  soldRevenueMicros: Schema.Finite,
  soldCostMicros: Schema.Finite,
});
export type DesignSalesTotal = typeof DesignSalesTotalSchema.Type;

export const LocalStockTransferSchema = Schema.Struct({
  id: Schema.String,
  designId: Schema.String,
  designName: Schema.String,
  direction: LocalTransferDirectionSchema,
  quantity: Schema.Finite,
  studioBalanceAfter: Schema.Finite,
  localBalanceAfter: Schema.Finite,
  notes: Schema.String,
  createdAt: Schema.String,
});
export type LocalStockTransfer = typeof LocalStockTransferSchema.Type;

export const CommissionMaterialSchema = Schema.Struct({
  commissionId: Schema.String,
  materialId: Schema.String,
  materialName: Schema.String,
  unit: MaterialUnitSchema,
  qtyMillis: Schema.Finite,
  unitCostMicros: Schema.Finite,
});
export type CommissionMaterial = typeof CommissionMaterialSchema.Type;

export const CommissionRecordSchema = Schema.Struct({
  id: Schema.String,
  clientName: Schema.String,
  kind: CommissionKindSchema,
  designId: Schema.NullOr(Schema.String),
  title: Schema.String,
  quantity: Schema.Finite,
  unitPriceMicros: Schema.Finite,
  totalPriceMicros: Schema.Finite,
  estimatedCostMicros: Schema.Finite,
  builtCostMicros: Schema.NullOr(Schema.Finite),
  materialsDeducted: Schema.Boolean,
  status: CommissionStatusSchema,
  saleId: Schema.NullOr(Schema.String),
  notes: Schema.String,
  createdAt: Schema.String,
  readyAt: Schema.NullOr(Schema.String),
  deliveredAt: Schema.NullOr(Schema.String),
  cancelledAt: Schema.NullOr(Schema.String),
  materials: Schema.Array(CommissionMaterialSchema),
});
export type CommissionRecord = typeof CommissionRecordSchema.Type;

export const ShopExpenseSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  amountMicros: Schema.Finite,
  category: ShopExpenseCategorySchema,
  notes: Schema.String,
  incurredAt: Schema.String,
  status: SaleStatusSchema,
  voidedAt: Schema.NullOr(Schema.String),
});
export type ShopExpense = typeof ShopExpenseSchema.Type;

export const SalesDailyProfitPointSchema = Schema.Struct({
  dayKey: Schema.String,
  monthKey: Schema.String,
  soldQty: Schema.Finite,
  directRevenueMicros: Schema.Finite,
  directCostMicros: Schema.Finite,
  wholesaleRevenueMicros: Schema.Finite,
  wholesaleCostMicros: Schema.Finite,
});
export type SalesDailyProfitPoint = typeof SalesDailyProfitPointSchema.Type;

export const ExpensesMonthlyRollupSchema = Schema.Struct({
  monthKey: Schema.String,
  expenseCount: Schema.Finite,
  totalAmountMicros: Schema.Finite,
});
export type ExpensesMonthlyRollup = typeof ExpensesMonthlyRollupSchema.Type;

export const ExpensesDailyPointSchema = Schema.Struct({
  dayKey: Schema.String,
  monthKey: Schema.String,
  totalAmountMicros: Schema.Finite,
});
export type ExpensesDailyPoint = typeof ExpensesDailyPointSchema.Type;

export const MaterialPurchasesMonthlyRollupSchema = Schema.Struct({
  monthKey: Schema.String,
  purchaseCount: Schema.Finite,
  totalCostMicros: Schema.Finite,
});
export type MaterialPurchasesMonthlyRollup =
  typeof MaterialPurchasesMonthlyRollupSchema.Type;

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
  finishedStockQty: Schema.Finite,
  localStockQty: Schema.Finite,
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
