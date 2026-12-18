import type { D1Database } from "@cloudflare/workers-types";
import { D1Client } from "@effect/sql-d1";
import {
  Clock,
  Context,
  DateTime,
  Effect,
  Layer,
  Option,
  Random,
  Schema,
} from "effect";
import * as Reactivity from "effect/reactivity/Reactivity";
import type { SqlClient } from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

import {
  computeBatchPlan,
  computeDesignForecast,
  type BatchTarget,
} from "../domain/forecast.ts";
import {
  ALLOWED_DESIGN_PHOTO_MIME_TYPES,
  BUILT_IN_DESIGN_CATEGORY_LABELS,
  BenchmarkStatusSchema,
  BuildStatusSchema,
  CUSTOM_DESIGN_CATEGORY_VALUE,
  CUSTOM_SUPPLIER_VALUE,
  DESIGN_CATEGORIES,
  DesignCategorySchema,
  MAX_DESIGN_PHOTOS,
  MaterialCategorySchema,
  MaterialUnitSchema,
  StockMovementKindSchema,
  VisionProviderSchema,
  type BatchPlanResult,
  type BuildMaterialSnapshot,
  type BuildRecord,
  type Design,
  type DesignCategory,
  type DesignForecast,
  type DesignPhoto,
  type DesignWithRecipe,
  type Material,
  type MaterialCategory,
  type MaterialPriceHistory,
  type MaterialUnit,
  type RecipeLine,
  type StockMovement,
  type VisionBenchmarkLine,
  type VisionBenchmarkRecord,
  type VisionBenchmarkSummary,
  type VisionProvider,
} from "../domain/types.ts";
import { scoreVisionBenchmark } from "../domain/vision-accuracy.ts";

export class DbUnavailableError extends Schema.TaggedError<
  DbUnavailableError,
  { readonly brand: unique symbol }
>()("DbUnavailableError", {
  message: Schema.String,
}) {}

export class DbQueryError extends Schema.TaggedError<
  DbQueryError,
  { readonly brand: unique symbol }
>()("DbQueryError", {
  message: Schema.String,
}) {}

export class ValidationError extends Schema.TaggedError<
  ValidationError,
  { readonly brand: unique symbol }
>()("ValidationError", {
  message: Schema.String,
}) {}

export class NotFoundError extends Schema.TaggedError<
  NotFoundError,
  { readonly brand: unique symbol }
>()("NotFoundError", {
  entity: Schema.String,
  id: Schema.String,
}) {}

export const ShortageDetailSchema = Schema.Struct({
  materialId: Schema.String,
  materialName: Schema.String,
  unit: MaterialUnitSchema,
  requiredMillis: Schema.Finite,
  availableMillis: Schema.Finite,
  deficitMillis: Schema.Finite,
});
export type ShortageDetail = typeof ShortageDetailSchema.Type;

export class InsufficientStockError extends Schema.TaggedError<
  InsufficientStockError,
  { readonly brand: unique symbol }
>()("InsufficientStockError", {
  message: Schema.String,
  shortages: Schema.Array(ShortageDetailSchema),
}) {}

export class BuildAlreadyVoidedError extends Schema.TaggedError<
  BuildAlreadyVoidedError,
  { readonly brand: unique symbol }
>()("BuildAlreadyVoidedError", {
  id: Schema.String,
}) {}

export type DbError = DbQueryError | DbUnavailableError;

export interface SessionRecord {
  readonly tokenHash: string;
  readonly email: string;
  readonly displayName: string;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  readonly expiresAt: string;
}

export interface CreateMaterialInput {
  readonly name: string;
  readonly category: MaterialCategory;
  readonly supplierName: string;
  readonly supplierCode: string;
  readonly unit: MaterialUnit;
  readonly stockQtyMillis: number;
  readonly lowStockThresholdMillis: number;
  readonly currentUnitCostMicros: number;
  readonly currency?: string | undefined;
  readonly notes?: string | undefined;
  readonly photo?: DesignPhotoInput | null | undefined;
  readonly copyPhotoFromMaterialId?: string | null | undefined;
}

export interface UpdateMaterialInput {
  readonly name?: string | undefined;
  readonly category?: MaterialCategory | undefined;
  readonly supplierName?: string | undefined;
  readonly supplierCode?: string | undefined;
  readonly unit?: MaterialUnit | undefined;
  readonly lowStockThresholdMillis?: number | undefined;
  readonly currentUnitCostMicros?: number | undefined;
  readonly notes?: string | undefined;
  readonly photo?: DesignPhotoInput | null | undefined;
  readonly archived?: boolean | undefined;
}

export interface MaterialPhotoBinary {
  readonly id: string;
  readonly materialId: string;
  readonly mimeType: string;
  readonly dataBase64: string;
}

export interface RecordPurchaseInput {
  readonly quantityMillis: number;
  readonly totalCostMicros: number;
  readonly supplierName?: string | undefined;
  readonly notes?: string | undefined;
}

export interface RecordAdjustmentInput {
  readonly deltaQtyMillis: number;
  readonly notes: string;
}

export interface RecipeLineInput {
  readonly materialId: string;
  readonly qtyPerUnitMillis: number;
  readonly notes?: string | undefined;
}

export interface DesignPhotoInput {
  readonly mimeType: string;
  readonly dataBase64: string;
}

export interface DesignPhotoBinary {
  readonly id: string;
  readonly designId: string;
  readonly mimeType: string;
  readonly dataBase64: string;
}

export interface AddDesignTypeResult {
  readonly name: string;
  readonly customDesignTypes: ReadonlyArray<string>;
}

export interface AddSupplierResult {
  readonly name: string;
  readonly suppliers: ReadonlyArray<string>;
}

export interface DeleteMaterialResult {
  readonly deletedId: string;
  readonly name: string;
}

export interface CreateDesignInput {
  readonly name: string;
  readonly sku?: string | undefined;
  readonly category: DesignCategory;
  readonly wholesalePriceMicros?: number | null | undefined;
  readonly retailPriceMicros: number | null;
  readonly notes?: string | undefined;
  readonly recipe?: ReadonlyArray<RecipeLineInput> | undefined;
  readonly photos?: ReadonlyArray<DesignPhotoInput> | undefined;
  readonly copyPhotoIds?: ReadonlyArray<string> | undefined;
}

export interface UpdateDesignInput {
  readonly name?: string | undefined;
  readonly sku?: string | undefined;
  readonly category?: DesignCategory | undefined;
  readonly wholesalePriceMicros?: number | null | undefined;
  readonly retailPriceMicros?: number | null | undefined;
  readonly notes?: string | undefined;
  readonly archived?: boolean | undefined;
}

export interface LogBuildInput {
  readonly designId: string;
  readonly quantityBuilt: number;
  readonly notes?: string | undefined;
}

export interface SaveVisionBenchmarkInput {
  readonly designId: string | null;
  readonly designName: string;
  readonly provider: VisionProvider;
  readonly model: string;
  readonly notes?: string | undefined;
  readonly lines: ReadonlyArray<{
    readonly materialId: string | null;
    readonly materialName: string;
    readonly unit: MaterialUnit;
    readonly estimatedQtyMillis: number;
    readonly actualQtyMillis: number;
    readonly confidence: number;
    readonly reasoning?: string | undefined;
  }>;
}

export interface MaterialFilter {
  readonly query?: string | undefined;
  readonly category?: MaterialCategory | undefined;
  readonly lowStockOnly?: boolean | undefined;
  readonly includeArchived?: boolean | undefined;
}

export interface ForecastSnapshot {
  readonly forecasts: ReadonlyArray<DesignForecast>;
  readonly lowStockMaterials: ReadonlyArray<Material>;
  readonly recentBuilds: ReadonlyArray<BuildRecord>;
}

export interface MaterialHistoryResult {
  readonly material: Material;
  readonly priceHistory: ReadonlyArray<MaterialPriceHistory>;
  readonly movements: ReadonlyArray<StockMovement>;
}

export interface VisionBenchmarksResult {
  readonly summary: VisionBenchmarkSummary;
  readonly benchmarks: ReadonlyArray<VisionBenchmarkRecord>;
}

export interface DbService {
  readonly ping: Effect.Effect<boolean, DbError>;
  readonly createSession: (
    input: SessionRecord
  ) => Effect.Effect<void, DbError>;
  readonly getSessionByTokenHash: (
    tokenHash: string
  ) => Effect.Effect<Option.Option<SessionRecord>, DbError>;
  readonly touchSession: (
    tokenHash: string,
    lastSeenAt: string,
    expiresAt: string
  ) => Effect.Effect<void, DbError>;
  readonly deleteSession: (tokenHash: string) => Effect.Effect<void, DbError>;

  readonly listMaterials: (
    filter?: MaterialFilter
  ) => Effect.Effect<ReadonlyArray<Material>, DbError>;
  readonly getMaterial: (
    id: string
  ) => Effect.Effect<Material, DbError | NotFoundError>;
  readonly createMaterial: (
    input: CreateMaterialInput
  ) => Effect.Effect<Material, DbError | ValidationError>;
  readonly updateMaterial: (
    id: string,
    input: UpdateMaterialInput
  ) => Effect.Effect<Material, DbError | ValidationError | NotFoundError>;
  readonly recordPurchase: (
    materialId: string,
    input: RecordPurchaseInput
  ) => Effect.Effect<
    {
      readonly material: Material;
      readonly priceHistoryEntry: MaterialPriceHistory;
      readonly movement: StockMovement;
    },
    DbError | ValidationError | NotFoundError
  >;
  readonly recordAdjustment: (
    materialId: string,
    input: RecordAdjustmentInput
  ) => Effect.Effect<
    { readonly material: Material; readonly movement: StockMovement },
    DbError | ValidationError | NotFoundError
  >;
  readonly getMaterialHistory: (
    materialId: string
  ) => Effect.Effect<MaterialHistoryResult, DbError | NotFoundError>;
  readonly getMaterialPhotoBinary: (
    photoId: string
  ) => Effect.Effect<MaterialPhotoBinary, DbError | NotFoundError>;
  readonly deleteMaterial: (
    id: string
  ) => Effect.Effect<
    DeleteMaterialResult,
    DbError | ValidationError | NotFoundError
  >;
  readonly listSuppliers: Effect.Effect<ReadonlyArray<string>, DbError>;
  readonly addSupplier: (
    name: string
  ) => Effect.Effect<AddSupplierResult, DbError | ValidationError>;

  readonly listDesigns: Effect.Effect<ReadonlyArray<DesignWithRecipe>, DbError>;
  readonly getDesignWithRecipe: (
    id: string
  ) => Effect.Effect<DesignWithRecipe, DbError | NotFoundError>;
  readonly createDesign: (
    input: CreateDesignInput
  ) => Effect.Effect<
    DesignWithRecipe,
    DbError | ValidationError | NotFoundError
  >;
  readonly updateDesign: (
    id: string,
    input: UpdateDesignInput
  ) => Effect.Effect<
    DesignWithRecipe,
    DbError | ValidationError | NotFoundError
  >;
  readonly saveRecipe: (
    designId: string,
    lines: ReadonlyArray<RecipeLineInput>
  ) => Effect.Effect<
    DesignWithRecipe,
    DbError | ValidationError | NotFoundError
  >;
  readonly getDesignPhotoBinary: (
    photoId: string
  ) => Effect.Effect<DesignPhotoBinary, DbError | NotFoundError>;
  readonly addDesignPhotos: (
    designId: string,
    photos: ReadonlyArray<DesignPhotoInput>
  ) => Effect.Effect<
    DesignWithRecipe,
    DbError | ValidationError | NotFoundError
  >;
  readonly deleteDesignPhoto: (
    designId: string,
    photoId: string
  ) => Effect.Effect<DesignWithRecipe, DbError | NotFoundError>;
  readonly listDesignTypes: Effect.Effect<ReadonlyArray<string>, DbError>;
  readonly addDesignType: (
    name: string
  ) => Effect.Effect<AddDesignTypeResult, DbError | ValidationError>;

  readonly getForecastSnapshot: Effect.Effect<ForecastSnapshot, DbError>;
  readonly computeBatchPlan: (
    targets: ReadonlyArray<BatchTarget>
  ) => Effect.Effect<BatchPlanResult, DbError>;
  readonly listBuilds: (
    limit?: number
  ) => Effect.Effect<ReadonlyArray<BuildRecord>, DbError>;
  readonly logBuild: (
    input: LogBuildInput
  ) => Effect.Effect<
    BuildRecord,
    DbError | ValidationError | NotFoundError | InsufficientStockError
  >;
  readonly voidBuild: (
    buildId: string
  ) => Effect.Effect<
    BuildRecord,
    DbError | NotFoundError | BuildAlreadyVoidedError
  >;

  readonly saveVisionBenchmark: (
    input: SaveVisionBenchmarkInput
  ) => Effect.Effect<VisionBenchmarkRecord, DbError | ValidationError>;
  readonly listVisionBenchmarks: Effect.Effect<VisionBenchmarksResult, DbError>;
}

const MAX_NAME_LEN = 120;
const MAX_CODE_LEN = 80;
const MAX_NOTES_LEN = 500;
const DEFAULT_LIMIT = 200;

interface MaterialRow {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly supplier_name: string;
  readonly supplier_code: string;
  readonly unit: string;
  readonly stock_qty_millis: number;
  readonly low_stock_threshold_millis: number;
  readonly current_unit_cost_micros: number;
  readonly currency: string;
  readonly notes: string;
  readonly photo_id: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly archived_at: string | null;
}

interface MaterialPhotoBinaryRow {
  readonly id: string;
  readonly material_id: string;
  readonly mime_type: string;
  readonly data_base64: string;
}

interface PriceHistoryRow {
  readonly id: string;
  readonly material_id: string;
  readonly previous_unit_cost_micros: number;
  readonly new_unit_cost_micros: number;
  readonly quantity_millis: number;
  readonly total_cost_micros: number;
  readonly supplier_name: string;
  readonly notes: string;
  readonly recorded_at: string;
}

interface MovementRow {
  readonly id: string;
  readonly material_id: string;
  readonly kind: string;
  readonly delta_qty_millis: number;
  readonly balance_after_millis: number;
  readonly unit_cost_micros: number;
  readonly reference_id: string | null;
  readonly notes: string;
  readonly created_at: string;
}

interface DesignRow {
  readonly id: string;
  readonly name: string;
  readonly sku: string;
  readonly category: string;
  readonly wholesale_price_micros: number | null;
  readonly retail_price_micros: number | null;
  readonly notes: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly archived_at: string | null;
}

interface RecipeLineRow {
  readonly design_id: string;
  readonly material_id: string;
  readonly qty_per_unit_millis: number;
  readonly notes: string;
}

interface DesignPhotoMetaRow {
  readonly id: string;
  readonly design_id: string;
  readonly mime_type: string;
  readonly sort_order: number;
  readonly created_at: string;
}

interface DesignPhotoBinaryRow {
  readonly id: string;
  readonly design_id: string;
  readonly mime_type: string;
  readonly data_base64: string;
}

interface DesignTypeRow {
  readonly name: string;
}

interface DesignCategoryRow {
  readonly category: string;
}

interface SupplierRow {
  readonly name: string;
}

interface MaterialSupplierRow {
  readonly supplier_name: string;
}

interface ReferencingDesignRow {
  readonly name: string;
}

interface BuildRow {
  readonly id: string;
  readonly design_id: string;
  readonly design_name: string;
  readonly quantity_built: number;
  readonly total_cost_micros: number;
  readonly status: string;
  readonly notes: string;
  readonly built_at: string;
  readonly voided_at: string | null;
}

interface BuildSnapshotRow {
  readonly build_id: string;
  readonly material_id: string;
  readonly material_name: string;
  readonly unit: string;
  readonly qty_deducted_millis: number;
  readonly unit_cost_micros: number;
}

interface VisionBenchmarkRow {
  readonly id: string;
  readonly design_id: string | null;
  readonly design_name: string;
  readonly provider: string;
  readonly model: string;
  readonly status: string;
  readonly overall_exact_match_pct: number | null;
  readonly overall_mape_pct: number | null;
  readonly recall_pct: number | null;
  readonly precision_pct: number | null;
  readonly estimated_cost_micros: number;
  readonly actual_cost_micros: number;
  readonly notes: string;
  readonly created_at: string;
}

interface VisionBenchmarkLineRow {
  readonly id: string;
  readonly benchmark_id: string;
  readonly material_id: string | null;
  readonly material_name: string;
  readonly unit: string;
  readonly estimated_qty_millis: number;
  readonly actual_qty_millis: number;
  readonly confidence: number;
  readonly reasoning: string;
}

const decodeMaterialCategory = Schema.decodeUnknownSync(MaterialCategorySchema);
const decodeMaterialUnit = Schema.decodeUnknownSync(MaterialUnitSchema);
const MAX_DESIGN_PHOTO_BYTES = 600_000;
const MAX_DESIGN_TYPE_LEN = 60;
const decodeDesignCategory = Schema.decodeUnknownSync(DesignCategorySchema);
const decodeMovementKind = Schema.decodeUnknownSync(StockMovementKindSchema);
const decodeBuildStatus = Schema.decodeUnknownSync(BuildStatusSchema);
const decodeVisionProvider = Schema.decodeUnknownSync(VisionProviderSchema);
const decodeBenchmarkStatus = Schema.decodeUnknownSync(BenchmarkStatusSchema);

const mapMaterialRow = (row: MaterialRow): Material => ({
  id: row.id,
  name: row.name,
  category: decodeMaterialCategory(row.category),
  supplierName: row.supplier_name,
  supplierCode: row.supplier_code,
  unit: decodeMaterialUnit(row.unit),
  stockQtyMillis: row.stock_qty_millis,
  lowStockThresholdMillis: row.low_stock_threshold_millis,
  currentUnitCostMicros: row.current_unit_cost_micros,
  currency: row.currency,
  notes: row.notes,
  photoUrl: row.photo_id ? `/api/material-photos/${row.photo_id}` : null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  archivedAt: row.archived_at,
});

const mapPriceHistoryRow = (row: PriceHistoryRow): MaterialPriceHistory => ({
  id: row.id,
  materialId: row.material_id,
  previousUnitCostMicros: row.previous_unit_cost_micros,
  newUnitCostMicros: row.new_unit_cost_micros,
  quantityMillis: row.quantity_millis,
  totalCostMicros: row.total_cost_micros,
  supplierName: row.supplier_name,
  notes: row.notes,
  recordedAt: row.recorded_at,
});

const mapMovementRow = (row: MovementRow): StockMovement => ({
  id: row.id,
  materialId: row.material_id,
  kind: decodeMovementKind(row.kind),
  deltaQtyMillis: row.delta_qty_millis,
  balanceAfterMillis: row.balance_after_millis,
  unitCostMicros: row.unit_cost_micros,
  referenceId: row.reference_id,
  notes: row.notes,
  createdAt: row.created_at,
});

const mapDesignRow = (row: DesignRow): Design => ({
  id: row.id,
  name: row.name,
  sku: row.sku,
  category: decodeDesignCategory(row.category),
  wholesalePriceMicros: row.wholesale_price_micros,
  retailPriceMicros: row.retail_price_micros,
  notes: row.notes,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  archivedAt: row.archived_at,
});

const mapRecipeLineRow = (row: RecipeLineRow): RecipeLine => ({
  designId: row.design_id,
  materialId: row.material_id,
  qtyPerUnitMillis: row.qty_per_unit_millis,
  notes: row.notes,
});

const mapDesignPhotoMetaRow = (row: DesignPhotoMetaRow): DesignPhoto => ({
  id: row.id,
  designId: row.design_id,
  mimeType: row.mime_type,
  sortOrder: row.sort_order,
  url: `/api/design-photos/${row.id}`,
  createdAt: row.created_at,
});

const validateDesignPhotos = (
  photos: ReadonlyArray<DesignPhotoInput>,
  existingCount = 0
): Effect.Effect<
  ReadonlyArray<{ readonly mimeType: string; readonly dataBase64: string }>,
  ValidationError
> => {
  if (existingCount + photos.length > MAX_DESIGN_PHOTOS) {
    return Effect.fail(
      new ValidationError({
        message: `Podés subir hasta ${MAX_DESIGN_PHOTOS} fotos por modelo.`,
      })
    );
  }
  const normalized: Array<{
    readonly mimeType: string;
    readonly dataBase64: string;
  }> = [];
  for (const photo of photos) {
    const mimeType = (photo.mimeType.split(";")[0] ?? "").trim().toLowerCase();
    if (
      !(ALLOWED_DESIGN_PHOTO_MIME_TYPES as ReadonlyArray<string>).includes(
        mimeType
      )
    ) {
      return Effect.fail(
        new ValidationError({
          message: "Solo podés subir imágenes JPG, PNG o WebP.",
        })
      );
    }
    const clean = photo.dataBase64
      .replace(/^data:image\/[a-z0-9+.-]+;base64,/iu, "")
      .replaceAll(/\s+/gu, "");
    if (
      clean.length === 0 ||
      clean.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]+={0,2}$/u.test(clean)
    ) {
      return Effect.fail(
        new ValidationError({
          message: "La foto elegida está dañada o vacía.",
        })
      );
    }
    const decodedBytes = Math.floor((clean.length * 3) / 4);
    if (decodedBytes > MAX_DESIGN_PHOTO_BYTES) {
      return Effect.fail(
        new ValidationError({
          message: "Una de las fotos supera el tamaño máximo permitido.",
        })
      );
    }
    normalized.push({ mimeType, dataBase64: clean });
  }
  return Effect.succeed(normalized);
};

const normalizeDesignCategory = (
  raw: string,
  existingCustomTypes: ReadonlyArray<string>
): Effect.Effect<
  { readonly category: string; readonly isCustom: boolean },
  ValidationError
> => {
  const collapsed = raw.trim().replaceAll(/\s+/gu, " ");
  if (
    collapsed.length === 0 ||
    collapsed.length > MAX_DESIGN_TYPE_LEN ||
    collapsed === CUSTOM_DESIGN_CATEGORY_VALUE
  ) {
    return Effect.fail(
      new ValidationError({
        message: `Escribí un tipo válido (hasta ${MAX_DESIGN_TYPE_LEN} caracteres).`,
      })
    );
  }
  const lower = collapsed.toLowerCase();
  for (const [key, label] of Object.entries(BUILT_IN_DESIGN_CATEGORY_LABELS)) {
    if (key.toLowerCase() === lower || label.toLowerCase() === lower) {
      return Effect.succeed({ category: key, isCustom: false });
    }
  }
  if ((DESIGN_CATEGORIES as ReadonlyArray<string>).includes(lower)) {
    return Effect.succeed({ category: lower, isCustom: false });
  }
  const existing = existingCustomTypes.find(
    (entry) => entry.toLowerCase() === lower
  );
  if (existing !== undefined) {
    return Effect.succeed({ category: existing, isCustom: true });
  }
  return Effect.succeed({ category: collapsed, isCustom: true });
};

const mapSnapshotRow = (row: BuildSnapshotRow): BuildMaterialSnapshot => ({
  buildId: row.build_id,
  materialId: row.material_id,
  materialName: row.material_name,
  unit: decodeMaterialUnit(row.unit),
  qtyDeductedMillis: row.qty_deducted_millis,
  unitCostMicros: row.unit_cost_micros,
});

const mapBenchmarkLineRow = (
  row: VisionBenchmarkLineRow
): VisionBenchmarkLine => ({
  id: row.id,
  benchmarkId: row.benchmark_id,
  materialId: row.material_id,
  materialName: row.material_name,
  unit: decodeMaterialUnit(row.unit),
  estimatedQtyMillis: row.estimated_qty_millis,
  actualQtyMillis: row.actual_qty_millis,
  confidence: row.confidence,
  reasoning: row.reasoning,
});

const makeId = (prefix: string) =>
  Effect.gen(function* () {
    const nowMs = yield* Clock.currentTimeMillis;
    const rand = yield* Random.nextInt;
    return `${prefix}-${nowMs}-${Math.abs(rand).toString(36)}`;
  });

const nowIso = Effect.gen(function* () {
  const now = yield* DateTime.now;
  return DateTime.formatIso(now);
});

const requireTrimmed = (
  raw: string,
  label: string,
  maxLen: number
): Effect.Effect<string, ValidationError> => {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return Effect.fail(
      new ValidationError({ message: `${label} is required` })
    );
  }
  if (trimmed.length > maxLen) {
    return Effect.fail(
      new ValidationError({
        message: `${label} must be ${maxLen} characters or fewer`,
      })
    );
  }
  return Effect.succeed(trimmed);
};

const optionalTrimmed = (
  raw: string | undefined,
  label: string,
  maxLen: number
): Effect.Effect<string, ValidationError> => {
  const trimmed = (raw ?? "").trim();
  if (trimmed.length > maxLen) {
    return Effect.fail(
      new ValidationError({
        message: `${label} must be ${maxLen} characters or fewer`,
      })
    );
  }
  return Effect.succeed(trimmed);
};

const requireNonNegativeInt = (
  value: number,
  label: string
): Effect.Effect<number, ValidationError> => {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    return Effect.fail(
      new ValidationError({
        message: `${label} must be a non-negative integer`,
      })
    );
  }
  return Effect.succeed(value);
};

const requirePositiveInt = (
  value: number,
  label: string
): Effect.Effect<number, ValidationError> => {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
    return Effect.fail(
      new ValidationError({ message: `${label} must be greater than zero` })
    );
  }
  return Effect.succeed(value);
};

const readDbBinding = async (): Promise<D1Database | null> => {
  const mod: unknown = await import("cloudflare:workers").catch(() => null);
  if (typeof mod === "object" && mod !== null && "env" in mod) {
    const rawEnv = (mod as { readonly env?: unknown }).env;
    if (typeof rawEnv === "object" && rawEnv !== null && "DB" in rawEnv) {
      return (rawEnv as { readonly DB?: D1Database }).DB ?? null;
    }
  }
  return null;
};

const withD1Client = <A>(
  getDb: () => Effect.Effect<D1Database, DbUnavailableError>,
  run: (client: D1Client.D1Client & SqlClient) => Effect.Effect<A, SqlError>
): Effect.Effect<A, DbError> =>
  Effect.gen(function* () {
    const db = yield* getDb();
    const result = yield* Effect.scoped(
      Effect.gen(function* () {
        const client = yield* D1Client.make({ db });
        const value = yield* run(client);

        return value;
      })
    ).pipe(
      Effect.provide(Reactivity.layer),
      Effect.mapError((cause) => {
        const parts: Array<string> = [
          cause.reason._tag,
          cause instanceof Error ? cause.message : String(cause),
        ];
        const inner = cause.reason.cause;
        if (inner instanceof Error) {
          parts.push(inner.message);
        } else if (typeof inner === "string") {
          parts.push(inner);
        }
        return new DbQueryError({ message: parts.join(": ") });
      })
    );

    return result;
  });

const buildDesignForecastsAndLists = (
  materials: ReadonlyArray<Material>,
  designs: ReadonlyArray<Design>,
  recipeLines: ReadonlyArray<RecipeLine>,
  designPhotos: ReadonlyArray<DesignPhoto> = []
) => {
  const materialsById = new Map<string, Material>();
  for (const m of materials) {
    materialsById.set(m.id, m);
  }
  const recipesByDesign = new Map<string, Array<RecipeLine>>();
  for (const line of recipeLines) {
    const existing = recipesByDesign.get(line.designId);
    if (existing) {
      existing.push(line);
    } else {
      recipesByDesign.set(line.designId, [line]);
    }
  }
  const photosByDesign = new Map<string, Array<DesignPhoto>>();
  for (const photo of designPhotos) {
    const existing = photosByDesign.get(photo.designId);
    if (existing) {
      existing.push(photo);
    } else {
      photosByDesign.set(photo.designId, [photo]);
    }
  }
  const designsWithRecipes: Array<DesignWithRecipe> = [];
  const forecasts: Array<DesignForecast> = [];

  for (const design of designs) {
    const recipe = recipesByDesign.get(design.id) ?? [];
    const photos = photosByDesign.get(design.id) ?? [];
    const forecast = computeDesignForecast(
      design,
      recipe,
      materialsById,
      photos[0]?.url ?? null
    );
    forecasts.push(forecast);
    designsWithRecipes.push({
      design,
      recipe,
      photos,
      unitCostMicros: forecast.unitCostMicros,
      canBuild: forecast.canBuild,
    });
  }

  return { materialsById, recipesByDesign, designsWithRecipes, forecasts };
};

const normalizeSupplierName = (
  raw: string,
  existingSuppliers: ReadonlyArray<string>
): Effect.Effect<string, ValidationError> => {
  const trimmed = raw.trim().replaceAll(/\s+/gu, " ");
  if (trimmed.length === 0 || trimmed === CUSTOM_SUPPLIER_VALUE) {
    return Effect.fail(
      new ValidationError({ message: "Escribí el nombre del local." })
    );
  }
  if (trimmed.length > MAX_NAME_LEN) {
    return Effect.fail(
      new ValidationError({
        message: `El nombre del local no puede superar ${MAX_NAME_LEN} caracteres.`,
      })
    );
  }
  const lower = trimmed.toLowerCase();
  const matched = existingSuppliers.find((s) => s.toLowerCase() === lower);
  return Effect.succeed(matched ?? trimmed);
};

const makeD1Service = (
  getDb: () => Effect.Effect<D1Database, DbUnavailableError>
): DbService => {
  const loadActiveMaterials = withD1Client(getDb, (sql) =>
    Effect.gen(function* () {
      const rows = yield* sql<MaterialRow>`
        SELECT m.id, m.name, m.category, m.supplier_name, m.supplier_code, m.unit,
               m.stock_qty_millis, m.low_stock_threshold_millis, m.current_unit_cost_micros,
               m.currency, m.notes, m.created_at, m.updated_at, m.archived_at,
               mp.id AS photo_id
        FROM materials m
        LEFT JOIN material_photos mp ON mp.material_id = m.id
        WHERE m.archived_at IS NULL
        ORDER BY m.name ASC
        LIMIT ${DEFAULT_LIMIT}
      `;
      return rows.map(mapMaterialRow);
    })
  );

  const loadActiveDesigns = withD1Client(getDb, (sql) =>
    Effect.gen(function* () {
      const rows = yield* sql<DesignRow>`
        SELECT id, name, sku, category, wholesale_price_micros, retail_price_micros, notes, created_at, updated_at, archived_at
        FROM designs
        WHERE archived_at IS NULL
        ORDER BY name ASC
        LIMIT ${DEFAULT_LIMIT}
      `;
      return rows.map(mapDesignRow);
    })
  );

  const loadAllRecipeLines = withD1Client(getDb, (sql) =>
    Effect.gen(function* () {
      const rows = yield* sql<RecipeLineRow>`
        SELECT design_id, material_id, qty_per_unit_millis, notes
        FROM recipe_lines
        ORDER BY design_id ASC, material_id ASC
      `;
      return rows.map(mapRecipeLineRow);
    })
  );

  const loadAllDesignPhotos = withD1Client(getDb, (sql) =>
    Effect.gen(function* () {
      const rows = yield* sql<DesignPhotoMetaRow>`
        SELECT id, design_id, mime_type, sort_order, created_at
        FROM design_photos
        ORDER BY design_id ASC, sort_order ASC, created_at ASC
      `;
      return rows.map(mapDesignPhotoMetaRow);
    })
  );

  const loadDesignPhotosForDesign = (designId: string) =>
    withD1Client(getDb, (sql) =>
      Effect.gen(function* () {
        const rows = yield* sql<DesignPhotoMetaRow>`
          SELECT id, design_id, mime_type, sort_order, created_at
          FROM design_photos
          WHERE design_id = ${designId}
          ORDER BY sort_order ASC, created_at ASC
        `;
        return rows.map(mapDesignPhotoMetaRow);
      })
    );

  const loadCustomDesignTypes = withD1Client(getDb, (sql) =>
    Effect.gen(function* () {
      const [typeRows, designCategoryRows] = yield* Effect.all([
        sql<DesignTypeRow>`
          SELECT name
          FROM design_types
          ORDER BY name COLLATE NOCASE ASC
        `,
        sql<DesignCategoryRow>`
          SELECT DISTINCT category
          FROM designs
          WHERE archived_at IS NULL
        `,
      ]);
      const builtInLower = new Set<string>();
      for (const [k, label] of Object.entries(
        BUILT_IN_DESIGN_CATEGORY_LABELS
      )) {
        builtInLower.add(k.toLowerCase());
        builtInLower.add(label.toLowerCase());
      }
      for (const k of DESIGN_CATEGORIES) {
        builtInLower.add(k.toLowerCase());
      }
      const seenLower = new Set<string>();
      const out: Array<string> = [];
      for (const candidate of [
        ...typeRows.map((r) => r.name),
        ...designCategoryRows.map((r) => r.category),
      ]) {
        const trimmed = candidate.trim().replaceAll(/\s+/gu, " ");
        if (trimmed.length === 0 || trimmed === CUSTOM_DESIGN_CATEGORY_VALUE) {
          continue;
        }
        const lower = trimmed.toLowerCase();
        if (builtInLower.has(lower) || seenLower.has(lower)) continue;
        seenLower.add(lower);
        out.push(trimmed);
      }
      out.sort((a, b) => a.localeCompare(b, "es-AR", { sensitivity: "base" }));
      return out;
    })
  );

  const loadSuppliers = withD1Client(getDb, (sql) =>
    Effect.gen(function* () {
      const [supplierRows, materialRows] = yield* Effect.all([
        sql<SupplierRow>`
          SELECT name
          FROM suppliers
          ORDER BY name COLLATE NOCASE ASC
        `,
        sql<MaterialSupplierRow>`
          SELECT DISTINCT supplier_name
          FROM materials
          WHERE archived_at IS NULL
        `,
      ]);
      const seenLower = new Set<string>();
      const out: Array<string> = [];
      for (const candidate of [
        ...supplierRows.map((r) => r.name),
        ...materialRows.map((r) => r.supplier_name),
      ]) {
        const trimmed = candidate.trim().replaceAll(/\s+/gu, " ");
        if (trimmed.length === 0 || trimmed === CUSTOM_SUPPLIER_VALUE) {
          continue;
        }
        const lower = trimmed.toLowerCase();
        if (seenLower.has(lower)) continue;
        seenLower.add(lower);
        out.push(trimmed);
      }
      out.sort((a, b) => a.localeCompare(b, "es-AR", { sensitivity: "base" }));
      return out;
    })
  );

  const getMaterialEffect = (id: string) =>
    Effect.gen(function* () {
      const rowOpt = yield* withD1Client(getDb, (sql) =>
        Effect.gen(function* () {
          const rows = yield* sql<MaterialRow>`
            SELECT m.id, m.name, m.category, m.supplier_name, m.supplier_code, m.unit,
                   m.stock_qty_millis, m.low_stock_threshold_millis, m.current_unit_cost_micros,
                   m.currency, m.notes, m.created_at, m.updated_at, m.archived_at,
                   mp.id AS photo_id
            FROM materials m
            LEFT JOIN material_photos mp ON mp.material_id = m.id
            WHERE m.id = ${id}
            LIMIT 1
          `;
          return rows[0] ? Option.some(mapMaterialRow(rows[0])) : Option.none();
        })
      );
      if (Option.isNone(rowOpt)) {
        return yield* new NotFoundError({ entity: "Material", id });
      }
      return rowOpt.value;
    });

  const getDesignWithRecipeEffect = (id: string) =>
    Effect.gen(function* () {
      const [designOpt, recipeRows, photos, materials] = yield* Effect.all([
        withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<DesignRow>`
              SELECT id, name, sku, category, wholesale_price_micros, retail_price_micros, notes, created_at, updated_at, archived_at
              FROM designs
              WHERE id = ${id}
              LIMIT 1
            `;
            return rows[0] ? Option.some(mapDesignRow(rows[0])) : Option.none();
          })
        ),
        withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<RecipeLineRow>`
              SELECT design_id, material_id, qty_per_unit_millis, notes
              FROM recipe_lines
              WHERE design_id = ${id}
              ORDER BY material_id ASC
            `;
            return rows.map(mapRecipeLineRow);
          })
        ),
        loadDesignPhotosForDesign(id),
        loadActiveMaterials,
      ]);
      if (Option.isNone(designOpt)) {
        return yield* new NotFoundError({ entity: "Design", id });
      }
      const materialsById = new Map<string, Material>();
      for (const m of materials) {
        materialsById.set(m.id, m);
      }
      const forecast = computeDesignForecast(
        designOpt.value,
        recipeRows,
        materialsById,
        photos[0]?.url ?? null
      );
      return {
        design: designOpt.value,
        recipe: recipeRows,
        photos,
        unitCostMicros: forecast.unitCostMicros,
        canBuild: forecast.canBuild,
      };
    });

  const validateAndNormalizeRecipeLines = (
    lines: ReadonlyArray<RecipeLineInput>
  ) =>
    Effect.gen(function* () {
      const seen = new Set<string>();
      const normalized: Array<{
        readonly materialId: string;
        readonly qtyPerUnitMillis: number;
        readonly notes: string;
      }> = [];

      for (const line of lines) {
        const materialId = yield* requireTrimmed(
          line.materialId,
          "Material ID",
          100
        );
        if (seen.has(materialId)) {
          return yield* new ValidationError({
            message: `Duplicate material "${materialId}" in recipe`,
          });
        }
        seen.add(materialId);
        const qtyPerUnitMillis = yield* requirePositiveInt(
          line.qtyPerUnitMillis,
          "Quantity per unit"
        );
        const notes = yield* optionalTrimmed(
          line.notes,
          "Line notes",
          MAX_NOTES_LEN
        );
        normalized.push({ materialId, qtyPerUnitMillis, notes });
      }

      if (normalized.length > 0) {
        const materials = yield* loadActiveMaterials;
        const activeIds = new Set(materials.map((m) => m.id));
        for (const item of normalized) {
          if (!activeIds.has(item.materialId)) {
            return yield* new NotFoundError({
              entity: "Material",
              id: item.materialId,
            });
          }
        }
      }

      return normalized;
    });

  const listBuildsEffect = (limit = 30) =>
    withD1Client(getDb, (sql) =>
      Effect.gen(function* () {
        const safeLimit = Math.max(1, Math.min(limit, 100));
        const buildRows = yield* sql<BuildRow>`
          SELECT id, design_id, design_name, quantity_built, total_cost_micros,
                 status, notes, built_at, voided_at
          FROM builds
          ORDER BY built_at DESC, id DESC
          LIMIT ${safeLimit}
        `;
        if (buildRows.length === 0) return [];

        const snapshotRows = yield* sql<BuildSnapshotRow>`
          SELECT bms.build_id, bms.material_id, bms.material_name, bms.unit,
                 bms.qty_deducted_millis, bms.unit_cost_micros
          FROM build_material_snapshots bms
          INNER JOIN builds b ON b.id = bms.build_id
          ORDER BY b.built_at DESC, bms.material_name ASC
        `;
        const byBuild = new Map<string, Array<BuildMaterialSnapshot>>();
        for (const row of snapshotRows) {
          const snap = mapSnapshotRow(row);
          const list = byBuild.get(snap.buildId);
          if (list) {
            list.push(snap);
          } else {
            byBuild.set(snap.buildId, [snap]);
          }
        }

        return buildRows.map((row) => ({
          id: row.id,
          designId: row.design_id,
          designName: row.design_name,
          quantityBuilt: row.quantity_built,
          totalCostMicros: row.total_cost_micros,
          status: decodeBuildStatus(row.status),
          notes: row.notes,
          builtAt: row.built_at,
          voidedAt: row.voided_at,
          snapshots: byBuild.get(row.id) ?? [],
        }));
      })
    );

  const getBuildByIdEffect = (buildId: string) =>
    withD1Client(getDb, (sql) =>
      Effect.gen(function* () {
        const rows = yield* sql<BuildRow>`
          SELECT id, design_id, design_name, quantity_built, total_cost_micros,
                 status, notes, built_at, voided_at
          FROM builds
          WHERE id = ${buildId}
          LIMIT 1
        `;
        const [row] = rows;
        if (!row) return Option.none<BuildRecord>();
        const snapRows = yield* sql<BuildSnapshotRow>`
          SELECT build_id, material_id, material_name, unit, qty_deducted_millis, unit_cost_micros
          FROM build_material_snapshots
          WHERE build_id = ${buildId}
          ORDER BY material_name ASC
        `;
        return Option.some<BuildRecord>({
          id: row.id,
          designId: row.design_id,
          designName: row.design_name,
          quantityBuilt: row.quantity_built,
          totalCostMicros: row.total_cost_micros,
          status: decodeBuildStatus(row.status),
          notes: row.notes,
          builtAt: row.built_at,
          voidedAt: row.voided_at,
          snapshots: snapRows.map(mapSnapshotRow),
        });
      })
    );

  return {
    ping: withD1Client(getDb, (sql) =>
      Effect.gen(function* () {
        const rows = yield* sql<{ readonly ok: number }>`SELECT 1 AS ok`;
        return rows[0]?.ok === 1;
      })
    ),

    createSession: (input) =>
      withD1Client(getDb, (sql) =>
        Effect.asVoid(sql`
            INSERT INTO sessions (token_hash, email, display_name, created_at, last_seen_at, expires_at)
            VALUES (${input.tokenHash}, ${input.email}, ${input.displayName}, ${input.createdAt}, ${input.lastSeenAt}, ${input.expiresAt})
          `)
      ),

    getSessionByTokenHash: (tokenHash) =>
      withD1Client(getDb, (sql) =>
        Effect.gen(function* () {
          const rows = yield* sql<{
            readonly token_hash: string;
            readonly email: string;
            readonly display_name: string;
            readonly created_at: string;
            readonly last_seen_at: string;
            readonly expires_at: string;
          }>`
            SELECT token_hash, email, display_name, created_at, last_seen_at, expires_at
            FROM sessions
            WHERE token_hash = ${tokenHash}
            LIMIT 1
          `;
          const [row] = rows;
          if (!row) return Option.none();
          return Option.some({
            tokenHash: row.token_hash,
            email: row.email,
            displayName: row.display_name,
            createdAt: row.created_at,
            lastSeenAt: row.last_seen_at,
            expiresAt: row.expires_at,
          });
        })
      ),

    touchSession: (tokenHash, lastSeenAt, expiresAt) =>
      withD1Client(getDb, (sql) =>
        Effect.asVoid(sql`
            UPDATE sessions
            SET last_seen_at = ${lastSeenAt}, expires_at = ${expiresAt}
            WHERE token_hash = ${tokenHash}
          `)
      ),

    deleteSession: (tokenHash) =>
      withD1Client(getDb, (sql) =>
        Effect.asVoid(sql`DELETE FROM sessions WHERE token_hash = ${tokenHash}`)
      ),

    listMaterials: (filter) =>
      withD1Client(getDb, (sql) =>
        Effect.gen(function* () {
          const rows = yield* sql<MaterialRow>`
            SELECT m.id, m.name, m.category, m.supplier_name, m.supplier_code, m.unit,
                   m.stock_qty_millis, m.low_stock_threshold_millis, m.current_unit_cost_micros,
                   m.currency, m.notes, m.created_at, m.updated_at, m.archived_at,
                   mp.id AS photo_id
            FROM materials m
            LEFT JOIN material_photos mp ON mp.material_id = m.id
            ORDER BY m.name ASC
            LIMIT ${DEFAULT_LIMIT}
          `;
          const all = rows.map(mapMaterialRow);
          const q = filter?.query?.trim().toLowerCase() ?? "";
          return all.filter((m) => {
            if (!filter?.includeArchived && m.archivedAt !== null) return false;
            if (filter?.category && m.category !== filter.category)
              return false;
            if (
              filter?.lowStockOnly &&
              m.stockQtyMillis > m.lowStockThresholdMillis
            ) {
              return false;
            }
            if (q.length > 0) {
              const hay =
                `${m.name} ${m.supplierName} ${m.supplierCode}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });
        })
      ),

    getMaterial: getMaterialEffect,

    createMaterial: (input) =>
      Effect.gen(function* () {
        const name = yield* requireTrimmed(
          input.name,
          "Material name",
          MAX_NAME_LEN
        );
        const existingSuppliers = yield* loadSuppliers;
        const supplierName = yield* normalizeSupplierName(
          input.supplierName,
          existingSuppliers
        );
        const supplierCode = yield* optionalTrimmed(
          input.supplierCode,
          "Supplier code",
          MAX_CODE_LEN
        );
        const stockQtyMillis = yield* requireNonNegativeInt(
          input.stockQtyMillis,
          "Initial stock"
        );
        const lowStockThresholdMillis = yield* requireNonNegativeInt(
          input.lowStockThresholdMillis,
          "Low-stock threshold"
        );
        const currentUnitCostMicros = yield* requireNonNegativeInt(
          input.currentUnitCostMicros,
          "Unit cost"
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notes",
          MAX_NOTES_LEN
        );
        let normalizedPhoto: {
          readonly mimeType: string;
          readonly dataBase64: string;
        } | null = null;
        if (input.photo !== undefined && input.photo !== null) {
          const validated = yield* validateDesignPhotos([input.photo], 0);
          normalizedPhoto = validated[0] ?? null;
        } else if (
          input.copyPhotoFromMaterialId !== undefined &&
          input.copyPhotoFromMaterialId !== null &&
          input.copyPhotoFromMaterialId.trim().length > 0
        ) {
          const sourceMatId = input.copyPhotoFromMaterialId.trim();
          const copiedOpt = yield* withD1Client(getDb, (sql) =>
            Effect.gen(function* () {
              const rows = yield* sql<MaterialPhotoBinaryRow>`
                SELECT id, material_id, mime_type, data_base64
                FROM material_photos
                WHERE material_id = ${sourceMatId}
                LIMIT 1
              `;
              return rows[0] ? Option.some(rows[0]) : Option.none();
            })
          );
          if (Option.isSome(copiedOpt)) {
            normalizedPhoto = {
              mimeType: copiedOpt.value.mime_type,
              dataBase64: copiedOpt.value.data_base64,
            };
          }
        }
        const trimmedCurr = input.currency?.trim() ?? "";
        const currency = (
          trimmedCurr.length > 0 ? trimmedCurr : "ARS"
        ).toUpperCase();
        const id = yield* makeId("mat");
        const movId = yield* makeId("mov");
        let photoId: string | null = null;
        if (normalizedPhoto) {
          photoId = yield* makeId("mph");
        }
        const createdAt = yield* nowIso;

        yield* withD1Client(getDb, (sql) => {
          const stmts = [
            sql`
              INSERT INTO materials (
                id, name, category, supplier_name, supplier_code, unit,
                stock_qty_millis, low_stock_threshold_millis, current_unit_cost_micros,
                currency, notes, created_at, updated_at, archived_at
              ) VALUES (
                ${id}, ${name}, ${input.category}, ${supplierName}, ${supplierCode}, ${input.unit},
                ${stockQtyMillis}, ${lowStockThresholdMillis}, ${currentUnitCostMicros},
                ${currency}, ${notes}, ${createdAt}, ${createdAt}, ${null}
              )
            `,
          ];
          if (stockQtyMillis > 0) {
            stmts.push(
              sql`
                INSERT INTO stock_movements (
                  id, material_id, kind, delta_qty_millis, balance_after_millis,
                  unit_cost_micros, reference_id, notes, created_at
                ) VALUES (
                  ${movId}, ${id}, ${"initial"}, ${stockQtyMillis}, ${stockQtyMillis},
                  ${currentUnitCostMicros}, ${null}, ${"Opening stock"}, ${createdAt}
                )
              `
            );
          }
          stmts.push(
            sql`
              INSERT OR IGNORE INTO suppliers (name, created_at)
              VALUES (${supplierName}, ${createdAt})
            `
          );
          if (normalizedPhoto && photoId) {
            stmts.push(
              sql`
                INSERT INTO material_photos (
                  id, material_id, mime_type, data_base64, created_at
                ) VALUES (
                  ${photoId}, ${id}, ${normalizedPhoto.mimeType}, ${normalizedPhoto.dataBase64}, ${createdAt}
                )
              `
            );
          }
          return sql.batch(stmts);
        });

        return {
          id,
          name,
          category: input.category,
          supplierName,
          supplierCode,
          unit: input.unit,
          stockQtyMillis,
          lowStockThresholdMillis,
          currentUnitCostMicros,
          currency,
          notes,
          photoUrl: photoId ? `/api/material-photos/${photoId}` : null,
          createdAt,
          updatedAt: createdAt,
          archivedAt: null,
        };
      }),

    updateMaterial: (id, input) =>
      Effect.gen(function* () {
        const existing = yield* getMaterialEffect(id);
        let { name } = existing;
        if (input.name !== undefined) {
          name = yield* requireTrimmed(
            input.name,
            "Material name",
            MAX_NAME_LEN
          );
        }
        let { supplierName } = existing;
        let saveSupplier = false;
        if (input.supplierName !== undefined) {
          const existingSuppliers = yield* loadSuppliers;
          supplierName = yield* normalizeSupplierName(
            input.supplierName,
            existingSuppliers
          );
          saveSupplier = true;
        }
        let { supplierCode } = existing;
        if (input.supplierCode !== undefined) {
          supplierCode = yield* optionalTrimmed(
            input.supplierCode,
            "Supplier code",
            MAX_CODE_LEN
          );
        }
        let { lowStockThresholdMillis } = existing;
        if (input.lowStockThresholdMillis !== undefined) {
          lowStockThresholdMillis = yield* requireNonNegativeInt(
            input.lowStockThresholdMillis,
            "Low-stock threshold"
          );
        }
        let { currentUnitCostMicros } = existing;
        if (input.currentUnitCostMicros !== undefined) {
          currentUnitCostMicros = yield* requireNonNegativeInt(
            input.currentUnitCostMicros,
            "Unit cost"
          );
        }
        let { notes } = existing;
        if (input.notes !== undefined) {
          notes = yield* optionalTrimmed(input.notes, "Notes", MAX_NOTES_LEN);
        }
        let photoAction:
          | { readonly kind: "keep" }
          | { readonly kind: "remove" }
          | {
              readonly kind: "replace";
              readonly photoId: string;
              readonly mimeType: string;
              readonly dataBase64: string;
            } = { kind: "keep" };
        if (input.photo === null) {
          photoAction = { kind: "remove" };
        } else if (input.photo !== undefined) {
          const [photo] = yield* validateDesignPhotos([input.photo], 0);
          if (photo) {
            const newPhotoId = yield* makeId("mph");
            photoAction = {
              kind: "replace",
              photoId: newPhotoId,
              mimeType: photo.mimeType,
              dataBase64: photo.dataBase64,
            };
          }
        }

        const category = input.category ?? existing.category;
        const unit = input.unit ?? existing.unit;
        const updatedAt = yield* nowIso;
        let { archivedAt } = existing;
        if (input.archived === true) {
          archivedAt = existing.archivedAt ?? updatedAt;
        } else if (input.archived === false) {
          archivedAt = null;
        }

        yield* withD1Client(getDb, (sql) => {
          const stmts = [
            sql`
              UPDATE materials
              SET name = ${name},
                  category = ${category},
                  supplier_name = ${supplierName},
                  supplier_code = ${supplierCode},
                  unit = ${unit},
                  low_stock_threshold_millis = ${lowStockThresholdMillis},
                  current_unit_cost_micros = ${currentUnitCostMicros},
                  notes = ${notes},
                  updated_at = ${updatedAt},
                  archived_at = ${archivedAt}
              WHERE id = ${id}
            `,
          ];
          if (saveSupplier) {
            stmts.push(
              sql`
                INSERT OR IGNORE INTO suppliers (name, created_at)
                VALUES (${supplierName}, ${updatedAt})
              `
            );
          }
          if (photoAction.kind === "remove") {
            stmts.push(
              sql`DELETE FROM material_photos WHERE material_id = ${id}`
            );
          } else if (photoAction.kind === "replace") {
            stmts.push(
              sql`DELETE FROM material_photos WHERE material_id = ${id}`,
              sql`
                INSERT INTO material_photos (
                  id, material_id, mime_type, data_base64, created_at
                ) VALUES (
                  ${photoAction.photoId}, ${id}, ${photoAction.mimeType}, ${photoAction.dataBase64}, ${updatedAt}
                )
              `
            );
          }
          return sql.batch(stmts);
        });

        let { photoUrl } = existing;
        if (photoAction.kind === "remove") {
          photoUrl = null;
        } else if (photoAction.kind === "replace") {
          photoUrl = `/api/material-photos/${photoAction.photoId}`;
        }

        return {
          ...existing,
          name,
          category,
          supplierName,
          supplierCode,
          unit,
          lowStockThresholdMillis,
          currentUnitCostMicros,
          notes,
          photoUrl,
          updatedAt,
          archivedAt,
        };
      }),

    getMaterialPhotoBinary: (photoId) =>
      Effect.gen(function* () {
        const rowOpt = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<MaterialPhotoBinaryRow>`
              SELECT id, material_id, mime_type, data_base64
              FROM material_photos
              WHERE id = ${photoId}
              LIMIT 1
            `;
            return rows[0] ? Option.some(rows[0]) : Option.none();
          })
        );
        if (Option.isNone(rowOpt)) {
          return yield* new NotFoundError({
            entity: "MaterialPhoto",
            id: photoId,
          });
        }
        return {
          id: rowOpt.value.id,
          materialId: rowOpt.value.material_id,
          mimeType: rowOpt.value.mime_type,
          dataBase64: rowOpt.value.data_base64,
        };
      }),

    deleteMaterial: (id) =>
      Effect.gen(function* () {
        const existing = yield* getMaterialEffect(id);
        const referencing = yield* withD1Client(
          getDb,
          (sql) =>
            sql<ReferencingDesignRow>`
            SELECT d.name
            FROM recipe_lines rl
            INNER JOIN designs d ON d.id = rl.design_id
            WHERE rl.material_id = ${id} AND d.archived_at IS NULL
            ORDER BY d.name ASC
            LIMIT 5
          `
        );
        if (referencing.length > 0) {
          const names = referencing.map((r) => `«${r.name}»`).join(", ");
          return yield* new ValidationError({
            message: `No podés eliminar este insumo porque se usa en ${names}. Quitalo de los materiales primero.`,
          });
        }
        const deletedAt = yield* nowIso;
        yield* withD1Client(getDb, (sql) =>
          sql.batch([
            sql`
              UPDATE materials
              SET archived_at = ${deletedAt},
                  updated_at = ${deletedAt}
              WHERE id = ${id}
            `,
            sql`DELETE FROM material_photos WHERE material_id = ${id}`,
          ])
        );
        return { deletedId: id, name: existing.name };
      }),

    listSuppliers: loadSuppliers,

    addSupplier: (name) =>
      Effect.gen(function* () {
        const existingSuppliers = yield* loadSuppliers;
        const normalized = yield* normalizeSupplierName(
          name,
          existingSuppliers
        );
        const createdAt = yield* nowIso;
        yield* withD1Client(
          getDb,
          (sql) => sql`
            INSERT OR IGNORE INTO suppliers (name, created_at)
            VALUES (${normalized}, ${createdAt})
          `
        );
        const suppliers = yield* loadSuppliers;
        return { name: normalized, suppliers };
      }),

    recordPurchase: (materialId, input) =>
      Effect.gen(function* () {
        const existing = yield* getMaterialEffect(materialId);
        const quantityMillis = yield* requirePositiveInt(
          input.quantityMillis,
          "Purchase quantity"
        );
        const totalCostMicros = yield* requireNonNegativeInt(
          input.totalCostMicros,
          "Total cost"
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notes",
          MAX_NOTES_LEN
        );
        const supplierName =
          input.supplierName === undefined
            ? existing.supplierName
            : yield* requireTrimmed(
                input.supplierName,
                "Supplier name",
                MAX_NAME_LEN
              );

        const newUnitCostMicros = Math.round(
          (totalCostMicros * 1000) / quantityMillis
        );
        const priceId = yield* makeId("price");
        const movId = yield* makeId("mov");
        const recordedAt = yield* nowIso;

        yield* withD1Client(getDb, (sql) =>
          sql.batch([
            sql`
              UPDATE materials
              SET stock_qty_millis = stock_qty_millis + ${quantityMillis},
                  current_unit_cost_micros = ${newUnitCostMicros},
                  supplier_name = ${supplierName},
                  updated_at = ${recordedAt}
              WHERE id = ${materialId}
            `,
            sql`
              INSERT INTO material_price_history (
                id, material_id, previous_unit_cost_micros, new_unit_cost_micros,
                quantity_millis, total_cost_micros, supplier_name, notes, recorded_at
              ) VALUES (
                ${priceId}, ${materialId}, ${existing.currentUnitCostMicros}, ${newUnitCostMicros},
                ${quantityMillis}, ${totalCostMicros}, ${supplierName}, ${notes}, ${recordedAt}
              )
            `,
            sql`
              INSERT INTO stock_movements (
                id, material_id, kind, delta_qty_millis, balance_after_millis,
                unit_cost_micros, reference_id, notes, created_at
              )
              SELECT ${movId}, id, ${"purchase"}, ${quantityMillis}, stock_qty_millis,
                     ${newUnitCostMicros}, ${priceId}, ${notes}, ${recordedAt}
              FROM materials
              WHERE id = ${materialId}
            `,
          ])
        );

        const updatedMaterial = yield* getMaterialEffect(materialId);
        return {
          material: updatedMaterial,
          priceHistoryEntry: {
            id: priceId,
            materialId,
            previousUnitCostMicros: existing.currentUnitCostMicros,
            newUnitCostMicros,
            quantityMillis,
            totalCostMicros,
            supplierName,
            notes,
            recordedAt,
          },
          movement: {
            id: movId,
            materialId,
            kind: "purchase" as const,
            deltaQtyMillis: quantityMillis,
            balanceAfterMillis: updatedMaterial.stockQtyMillis,
            unitCostMicros: newUnitCostMicros,
            referenceId: priceId,
            notes,
            createdAt: recordedAt,
          },
        };
      }),

    recordAdjustment: (materialId, input) =>
      Effect.gen(function* () {
        const existing = yield* getMaterialEffect(materialId);
        if (
          !Number.isFinite(input.deltaQtyMillis) ||
          !Number.isInteger(input.deltaQtyMillis) ||
          input.deltaQtyMillis === 0
        ) {
          return yield* new ValidationError({
            message: "El cambio de stock no puede ser cero",
          });
        }
        if (existing.stockQtyMillis + input.deltaQtyMillis < 0) {
          return yield* new ValidationError({
            message: "No alcanza el stock para restar esa cantidad",
          });
        }
        const notes = yield* requireTrimmed(
          input.notes,
          "Adjustment reason",
          MAX_NOTES_LEN
        );
        const movId = yield* makeId("mov");
        const createdAt = yield* nowIso;

        yield* withD1Client(getDb, (sql) =>
          sql.batch([
            sql`
              UPDATE materials
              SET stock_qty_millis = stock_qty_millis + ${input.deltaQtyMillis},
                  updated_at = ${createdAt}
              WHERE id = ${materialId}
            `,
            sql`
              INSERT INTO stock_movements (
                id, material_id, kind, delta_qty_millis, balance_after_millis,
                unit_cost_micros, reference_id, notes, created_at
              )
              SELECT ${movId}, id, ${"adjustment"}, ${input.deltaQtyMillis}, stock_qty_millis,
                     ${existing.currentUnitCostMicros}, ${null}, ${notes}, ${createdAt}
              FROM materials
              WHERE id = ${materialId}
            `,
          ])
        ).pipe(
          Effect.catchTag(
            "DbQueryError",
            (err): Effect.Effect<never, ValidationError | DbQueryError> =>
              err.message.includes("ConstraintError") ||
              err.message.includes("CHECK constraint")
                ? Effect.fail(
                    new ValidationError({
                      message: "Adjustment would make stock negative",
                    })
                  )
                : Effect.fail(err)
          )
        );

        const updatedMaterial = yield* getMaterialEffect(materialId);
        return {
          material: updatedMaterial,
          movement: {
            id: movId,
            materialId,
            kind: "adjustment" as const,
            deltaQtyMillis: input.deltaQtyMillis,
            balanceAfterMillis: updatedMaterial.stockQtyMillis,
            unitCostMicros: existing.currentUnitCostMicros,
            referenceId: null,
            notes,
            createdAt,
          },
        };
      }),

    getMaterialHistory: (materialId) =>
      Effect.gen(function* () {
        const material = yield* getMaterialEffect(materialId);
        const [priceHistory, movements] = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const prices = yield* sql<PriceHistoryRow>`
              SELECT id, material_id, previous_unit_cost_micros, new_unit_cost_micros,
                     quantity_millis, total_cost_micros, supplier_name, notes, recorded_at
              FROM material_price_history
              WHERE material_id = ${materialId}
              ORDER BY recorded_at DESC, id DESC
              LIMIT 50
            `;
            const movs = yield* sql<MovementRow>`
              SELECT id, material_id, kind, delta_qty_millis, balance_after_millis,
                     unit_cost_micros, reference_id, notes, created_at
              FROM stock_movements
              WHERE material_id = ${materialId}
              ORDER BY created_at DESC, id DESC
              LIMIT 100
            `;
            return [
              prices.map(mapPriceHistoryRow),
              movs.map(mapMovementRow),
            ] as const;
          })
        );
        return { material, priceHistory, movements };
      }),

    listDesigns: Effect.gen(function* () {
      const [materials, designs, recipeLines, designPhotos] = yield* Effect.all(
        [
          loadActiveMaterials,
          loadActiveDesigns,
          loadAllRecipeLines,
          loadAllDesignPhotos,
        ]
      );
      const { designsWithRecipes } = buildDesignForecastsAndLists(
        materials,
        designs,
        recipeLines,
        designPhotos
      );
      return designsWithRecipes;
    }),

    getDesignWithRecipe: getDesignWithRecipeEffect,

    createDesign: (input) =>
      Effect.gen(function* () {
        const name = yield* requireTrimmed(
          input.name,
          "Design name",
          MAX_NAME_LEN
        );
        const sku = yield* optionalTrimmed(input.sku, "SKU", MAX_CODE_LEN);
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notes",
          MAX_NOTES_LEN
        );
        const existingCustomTypes = yield* loadCustomDesignTypes;
        const normalizedCategory = yield* normalizeDesignCategory(
          input.category,
          existingCustomTypes
        );
        let wholesalePriceMicros: number | null = null;
        if (
          input.wholesalePriceMicros !== undefined &&
          input.wholesalePriceMicros !== null
        ) {
          wholesalePriceMicros = yield* requireNonNegativeInt(
            input.wholesalePriceMicros,
            "Wholesale price"
          );
        }
        const retailPriceMicros =
          input.retailPriceMicros === null
            ? null
            : yield* requireNonNegativeInt(
                input.retailPriceMicros,
                "Retail price"
              );
        const normalizedRecipe = input.recipe
          ? yield* validateAndNormalizeRecipeLines(input.recipe)
          : [];
        const requestedCopyIds: Array<string> = [];
        const seenCopyIds = new Set<string>();
        for (const rawId of input.copyPhotoIds ?? []) {
          const trimmed = rawId.trim();
          if (trimmed.length === 0 || seenCopyIds.has(trimmed)) continue;
          seenCopyIds.add(trimmed);
          requestedCopyIds.push(trimmed);
        }
        if (requestedCopyIds.length > MAX_DESIGN_PHOTOS) {
          return yield* new ValidationError({
            message: `Up to ${MAX_DESIGN_PHOTOS} photos are allowed per design`,
          });
        }
        const copiedPhotos: Array<{
          readonly mimeType: string;
          readonly dataBase64: string;
        }> = [];
        if (requestedCopyIds.length > 0) {
          const loaded = yield* withD1Client(getDb, (sql) =>
            Effect.gen(function* () {
              const found: Array<DesignPhotoBinaryRow> = [];
              for (const sourcePhotoId of requestedCopyIds) {
                const rows = yield* sql<DesignPhotoBinaryRow>`
                  SELECT id, design_id, mime_type, data_base64
                  FROM design_photos
                  WHERE id = ${sourcePhotoId}
                  LIMIT 1
                `;
                if (rows[0]) found.push(rows[0]);
              }

              return found;
            })
          );
          for (const row of loaded) {
            copiedPhotos.push({
              mimeType: row.mime_type,
              dataBase64: row.data_base64,
            });
          }
        }
        const uploadedPhotos = input.photos
          ? yield* validateDesignPhotos(input.photos, copiedPhotos.length)
          : [];
        const normalizedPhotos = [...copiedPhotos, ...uploadedPhotos];
        const id = yield* makeId("des");
        const createdAt = yield* nowIso;
        const photoIds: Array<string> = [];
        for (let i = 0; i < normalizedPhotos.length; i += 1) {
          const pid = yield* makeId("dph");
          photoIds.push(`${pid}-${i}`);
        }

        yield* withD1Client(getDb, (sql) => {
          const stmts = [
            sql`
              INSERT INTO designs (
                id, name, sku, category, wholesale_price_micros, retail_price_micros, notes, created_at, updated_at, archived_at
              ) VALUES (
                ${id}, ${name}, ${sku}, ${normalizedCategory.category}, ${wholesalePriceMicros}, ${retailPriceMicros}, ${notes},
                ${createdAt}, ${createdAt}, ${null}
              )
            `,
          ];
          if (normalizedCategory.isCustom) {
            stmts.push(
              sql`
                INSERT OR IGNORE INTO design_types (name, created_at)
                VALUES (${normalizedCategory.category}, ${createdAt})
              `
            );
          }
          for (const line of normalizedRecipe) {
            stmts.push(
              sql`
                INSERT INTO recipe_lines (design_id, material_id, qty_per_unit_millis, notes)
                VALUES (${id}, ${line.materialId}, ${line.qtyPerUnitMillis}, ${line.notes})
              `
            );
          }
          for (let i = 0; i < normalizedPhotos.length; i += 1) {
            const photo = normalizedPhotos[i];
            const photoId = photoIds[i];
            if (!photo || !photoId) continue;
            stmts.push(
              sql`
                INSERT INTO design_photos (id, design_id, mime_type, data_base64, sort_order, created_at)
                VALUES (${photoId}, ${id}, ${photo.mimeType}, ${photo.dataBase64}, ${i}, ${createdAt})
              `
            );
          }
          return sql.batch(stmts);
        });

        return yield* getDesignWithRecipeEffect(id);
      }),

    updateDesign: (id, input) =>
      Effect.gen(function* () {
        const existingWrap = yield* getDesignWithRecipeEffect(id);
        const existing = existingWrap.design;
        const name =
          input.name === undefined
            ? existing.name
            : yield* requireTrimmed(input.name, "Design name", MAX_NAME_LEN);
        const sku =
          input.sku === undefined
            ? existing.sku
            : yield* optionalTrimmed(input.sku, "SKU", MAX_CODE_LEN);
        const notes =
          input.notes === undefined
            ? existing.notes
            : yield* optionalTrimmed(input.notes, "Notes", MAX_NOTES_LEN);
        let { category } = existing;
        let isCustomCategory = false;
        if (input.category !== undefined) {
          const existingCustomTypes = yield* loadCustomDesignTypes;
          ({ category, isCustom: isCustomCategory } =
            yield* normalizeDesignCategory(
              input.category,
              existingCustomTypes
            ));
        }
        let { wholesalePriceMicros } = existing;
        if (input.wholesalePriceMicros === null) {
          wholesalePriceMicros = null;
        } else if (input.wholesalePriceMicros !== undefined) {
          wholesalePriceMicros = yield* requireNonNegativeInt(
            input.wholesalePriceMicros,
            "Wholesale price"
          );
        }
        let { retailPriceMicros } = existing;
        if (input.retailPriceMicros === null) {
          retailPriceMicros = null;
        } else if (input.retailPriceMicros !== undefined) {
          retailPriceMicros = yield* requireNonNegativeInt(
            input.retailPriceMicros,
            "Retail price"
          );
        }
        const updatedAt = yield* nowIso;
        let { archivedAt } = existing;
        if (input.archived === true) {
          archivedAt = existing.archivedAt ?? updatedAt;
        } else if (input.archived === false) {
          archivedAt = null;
        }

        yield* withD1Client(getDb, (sql) => {
          const stmts = [
            sql`
              UPDATE designs
              SET name = ${name},
                  sku = ${sku},
                  category = ${category},
                  wholesale_price_micros = ${wholesalePriceMicros},
                  retail_price_micros = ${retailPriceMicros},
                  notes = ${notes},
                  updated_at = ${updatedAt},
                  archived_at = ${archivedAt}
              WHERE id = ${id}
            `,
          ];
          if (isCustomCategory) {
            stmts.push(
              sql`
                INSERT OR IGNORE INTO design_types (name, created_at)
                VALUES (${category}, ${updatedAt})
              `
            );
          }
          return sql.batch(stmts);
        });

        return yield* getDesignWithRecipeEffect(id);
      }),

    saveRecipe: (designId, lines) =>
      Effect.gen(function* () {
        yield* getDesignWithRecipeEffect(designId);
        const normalized = yield* validateAndNormalizeRecipeLines(lines);
        const updatedAt = yield* nowIso;

        yield* withD1Client(getDb, (sql) => {
          const stmts = [
            sql`DELETE FROM recipe_lines WHERE design_id = ${designId}`,
            sql`UPDATE designs SET updated_at = ${updatedAt} WHERE id = ${designId}`,
          ];
          for (const line of normalized) {
            stmts.push(
              sql`
                INSERT INTO recipe_lines (design_id, material_id, qty_per_unit_millis, notes)
                VALUES (${designId}, ${line.materialId}, ${line.qtyPerUnitMillis}, ${line.notes})
              `
            );
          }
          return sql.batch(stmts);
        });

        return yield* getDesignWithRecipeEffect(designId);
      }),

    getDesignPhotoBinary: (photoId) =>
      Effect.gen(function* () {
        const rowOpt = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<DesignPhotoBinaryRow>`
              SELECT id, design_id, mime_type, data_base64
              FROM design_photos
              WHERE id = ${photoId}
              LIMIT 1
            `;
            return rows[0] ? Option.some(rows[0]) : Option.none();
          })
        );
        if (Option.isNone(rowOpt)) {
          return yield* new NotFoundError({
            entity: "DesignPhoto",
            id: photoId,
          });
        }
        return {
          id: rowOpt.value.id,
          designId: rowOpt.value.design_id,
          mimeType: rowOpt.value.mime_type,
          dataBase64: rowOpt.value.data_base64,
        };
      }),

    addDesignPhotos: (designId, photos) =>
      Effect.gen(function* () {
        const existing = yield* getDesignWithRecipeEffect(designId);
        if (photos.length === 0) {
          return yield* new ValidationError({
            message: "Elegí al menos una foto para subir.",
          });
        }
        const normalized = yield* validateDesignPhotos(
          photos,
          existing.photos.length
        );
        const updatedAt = yield* nowIso;
        let baseSort = 0;
        for (const photo of existing.photos) {
          if (photo.sortOrder + 1 > baseSort) {
            baseSort = photo.sortOrder + 1;
          }
        }
        const photoIds: Array<string> = [];
        for (let i = 0; i < normalized.length; i += 1) {
          const pid = yield* makeId("dph");
          photoIds.push(`${pid}-${i}`);
        }

        yield* withD1Client(getDb, (sql) => {
          const stmts = [
            sql`UPDATE designs SET updated_at = ${updatedAt} WHERE id = ${designId}`,
          ];
          for (let i = 0; i < normalized.length; i += 1) {
            const photo = normalized[i];
            const photoId = photoIds[i];
            if (!photo || !photoId) continue;
            stmts.push(
              sql`
                INSERT INTO design_photos (id, design_id, mime_type, data_base64, sort_order, created_at)
                VALUES (${photoId}, ${designId}, ${photo.mimeType}, ${photo.dataBase64}, ${baseSort + i}, ${updatedAt})
              `
            );
          }
          return sql.batch(stmts);
        });

        return yield* getDesignWithRecipeEffect(designId);
      }),

    deleteDesignPhoto: (designId, photoId) =>
      Effect.gen(function* () {
        const existing = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<{ readonly id: string }>`
              SELECT id
              FROM design_photos
              WHERE id = ${photoId} AND design_id = ${designId}
              LIMIT 1
            `;
            return rows[0] ? Option.some(rows[0]) : Option.none();
          })
        );
        if (Option.isNone(existing)) {
          return yield* new NotFoundError({
            entity: "DesignPhoto",
            id: photoId,
          });
        }
        const updatedAt = yield* nowIso;
        yield* withD1Client(getDb, (sql) =>
          sql.batch([
            sql`DELETE FROM design_photos WHERE id = ${photoId} AND design_id = ${designId}`,
            sql`UPDATE designs SET updated_at = ${updatedAt} WHERE id = ${designId}`,
          ])
        );
        return yield* getDesignWithRecipeEffect(designId);
      }),

    listDesignTypes: loadCustomDesignTypes,

    addDesignType: (name) =>
      Effect.gen(function* () {
        const existingCustomTypes = yield* loadCustomDesignTypes;
        const normalized = yield* normalizeDesignCategory(
          name,
          existingCustomTypes
        );
        if (normalized.isCustom) {
          const createdAt = yield* nowIso;
          yield* withD1Client(
            getDb,
            (sql) => sql`
              INSERT OR IGNORE INTO design_types (name, created_at)
              VALUES (${normalized.category}, ${createdAt})
            `
          );
        }
        const customDesignTypes = yield* loadCustomDesignTypes;
        return {
          name: normalized.category,
          customDesignTypes,
        };
      }),

    getForecastSnapshot: Effect.gen(function* () {
      const [materials, designs, recipeLines, designPhotos, recentBuilds] =
        yield* Effect.all([
          loadActiveMaterials,
          loadActiveDesigns,
          loadAllRecipeLines,
          loadAllDesignPhotos,
          listBuildsEffect(25),
        ]);
      const { forecasts } = buildDesignForecastsAndLists(
        materials,
        designs,
        recipeLines,
        designPhotos
      );
      const lowStockMaterials = materials.filter(
        (m) => m.stockQtyMillis <= m.lowStockThresholdMillis
      );

      return { forecasts, lowStockMaterials, recentBuilds };
    }),

    computeBatchPlan: (targets) =>
      Effect.gen(function* () {
        const [materials, designs, recipeLines, designPhotos] =
          yield* Effect.all([
            loadActiveMaterials,
            loadActiveDesigns,
            loadAllRecipeLines,
            loadAllDesignPhotos,
          ]);
        const { materialsById, recipesByDesign } = buildDesignForecastsAndLists(
          materials,
          designs,
          recipeLines,
          designPhotos
        );
        return computeBatchPlan(targets, recipesByDesign, materialsById);
      }),

    listBuilds: listBuildsEffect,

    logBuild: (input) =>
      Effect.gen(function* () {
        const quantityBuilt = yield* requirePositiveInt(
          input.quantityBuilt,
          "Quantity built"
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Build notes",
          MAX_NOTES_LEN
        );
        const designWrap = yield* getDesignWithRecipeEffect(input.designId);
        if (designWrap.recipe.length === 0) {
          return yield* new ValidationError({
            message: `El modelo «${designWrap.design.name}» todavía no tiene materiales`,
          });
        }

        const materials = yield* loadActiveMaterials;
        const materialsById = new Map<string, Material>();
        for (const m of materials) {
          materialsById.set(m.id, m);
        }

        const shortages: Array<ShortageDetail> = [];
        const planLines: Array<{
          readonly material: Material;
          readonly deductMillis: number;
          readonly movId: string;
        }> = [];
        let totalCostMicros = 0;

        for (const line of designWrap.recipe) {
          const material = materialsById.get(line.materialId);
          const requiredMillis = line.qtyPerUnitMillis * quantityBuilt;
          if (!material) {
            shortages.push({
              materialId: line.materialId,
              materialName: "Missing material",
              unit: "pcs",
              requiredMillis,
              availableMillis: 0,
              deficitMillis: requiredMillis,
            });
            continue;
          }
          if (material.stockQtyMillis < requiredMillis) {
            shortages.push({
              materialId: material.id,
              materialName: material.name,
              unit: material.unit,
              requiredMillis,
              availableMillis: material.stockQtyMillis,
              deficitMillis: requiredMillis - material.stockQtyMillis,
            });
          } else {
            const movId = yield* makeId("mov");
            totalCostMicros += Math.round(
              (requiredMillis * material.currentUnitCostMicros) / 1000
            );
            planLines.push({
              material,
              deductMillis: requiredMillis,
              movId,
            });
          }
        }

        if (shortages.length > 0) {
          return yield* new InsufficientStockError({
            message: `No alcanza el stock para armar ${quantityBuilt} × ${designWrap.design.name}`,
            shortages,
          });
        }

        const buildId = yield* makeId("bld");
        const builtAt = yield* nowIso;

        yield* withD1Client(getDb, (sql) => {
          const stmts = [
            sql`
              INSERT INTO builds (
                id, design_id, design_name, quantity_built, total_cost_micros,
                status, notes, built_at, voided_at
              ) VALUES (
                ${buildId}, ${designWrap.design.id}, ${designWrap.design.name}, ${quantityBuilt},
                ${totalCostMicros}, ${"active"}, ${notes}, ${builtAt}, ${null}
              )
            `,
          ];
          for (const item of planLines) {
            stmts.push(
              sql`
                INSERT INTO build_material_snapshots (
                  build_id, material_id, material_name, unit, qty_deducted_millis, unit_cost_micros
                ) VALUES (
                  ${buildId}, ${item.material.id}, ${item.material.name}, ${item.material.unit},
                  ${item.deductMillis}, ${item.material.currentUnitCostMicros}
                )
              `,
              sql`
                UPDATE materials
                SET stock_qty_millis = stock_qty_millis - ${item.deductMillis},
                    updated_at = ${builtAt}
                WHERE id = ${item.material.id}
              `,
              sql`
                INSERT INTO stock_movements (
                  id, material_id, kind, delta_qty_millis, balance_after_millis,
                  unit_cost_micros, reference_id, notes, created_at
                )
                SELECT ${item.movId}, id, ${"build"}, ${-item.deductMillis}, stock_qty_millis,
                       ${item.material.currentUnitCostMicros}, ${buildId}, ${notes}, ${builtAt}
                FROM materials
                WHERE id = ${item.material.id}
              `
            );
          }
          return sql.batch(stmts);
        }).pipe(
          Effect.catchTag("DbQueryError", (err) => {
            if (!(
              err.message.includes("ConstraintError") ||
              err.message.includes("CHECK constraint")
            )) {
              return Effect.fail(err);
            }
            return Effect.gen(function* () {
              const freshMaterials = yield* loadActiveMaterials;
              const freshMap = new Map(freshMaterials.map((m) => [m.id, m]));
              const raceShortages: Array<ShortageDetail> = [];
              for (const item of planLines) {
                const fresh = freshMap.get(item.material.id);
                const avail = fresh ? fresh.stockQtyMillis : 0;
                if (avail < item.deductMillis) {
                  raceShortages.push({
                    materialId: item.material.id,
                    materialName: item.material.name,
                    unit: item.material.unit,
                    requiredMillis: item.deductMillis,
                    availableMillis: avail,
                    deficitMillis: item.deductMillis - avail,
                  });
                }
              }
              return yield* new InsufficientStockError({
                message: `No alcanzó el stock para armar ${designWrap.design.name}`,
                shortages: raceShortages,
              });
            });
          })
        );

        const createdOpt = yield* getBuildByIdEffect(buildId);
        if (Option.isNone(createdOpt)) {
          return yield* new DbQueryError({
            message: "Created build could not be read back",
          });
        }
        return createdOpt.value;
      }),

    voidBuild: (buildId) =>
      Effect.gen(function* () {
        const buildOpt = yield* getBuildByIdEffect(buildId);
        if (Option.isNone(buildOpt)) {
          return yield* new NotFoundError({ entity: "Build", id: buildId });
        }
        const build = buildOpt.value;
        if (build.status !== "active") {
          return yield* new BuildAlreadyVoidedError({ id: buildId });
        }

        const voidedAt = yield* nowIso;
        const movPairs: Array<{
          readonly snap: BuildMaterialSnapshot;
          readonly movId: string;
        }> = [];
        for (const snap of build.snapshots) {
          const movId = yield* makeId("mov");
          movPairs.push({ snap, movId });
        }

        yield* withD1Client(getDb, (sql) => {
          const stmts = [
            sql`
              UPDATE builds
              SET status = ${"voided"}, voided_at = ${voidedAt}
              WHERE id = ${buildId} AND status = ${"active"}
            `,
          ];
          for (const { snap, movId } of movPairs) {
            stmts.push(
              sql`
                UPDATE materials
                SET stock_qty_millis = stock_qty_millis + ${snap.qtyDeductedMillis},
                    updated_at = ${voidedAt}
                WHERE id = ${snap.materialId}
              `,
              sql`
                INSERT INTO stock_movements (
                  id, material_id, kind, delta_qty_millis, balance_after_millis,
                  unit_cost_micros, reference_id, notes, created_at
                )
                SELECT ${movId}, id, ${"build_void"}, ${snap.qtyDeductedMillis}, stock_qty_millis,
                       ${snap.unitCostMicros}, ${buildId}, ${`Void build of ${build.designName}`}, ${voidedAt}
                FROM materials
                WHERE id = ${snap.materialId}
              `
            );
          }
          return sql.batch(stmts);
        }).pipe(
          Effect.catchTag(
            "DbQueryError",
            (
              err
            ): Effect.Effect<never, BuildAlreadyVoidedError | DbQueryError> =>
              err.message.includes("UniqueViolation") ||
              err.message.includes("UNIQUE constraint")
                ? Effect.fail(new BuildAlreadyVoidedError({ id: buildId }))
                : Effect.fail(err)
          )
        );

        const updatedOpt = yield* getBuildByIdEffect(buildId);
        if (Option.isNone(updatedOpt)) {
          return yield* new NotFoundError({ entity: "Build", id: buildId });
        }
        return updatedOpt.value;
      }),

    saveVisionBenchmark: (input) =>
      Effect.gen(function* () {
        const designName = yield* requireTrimmed(
          input.designName,
          "Design name",
          MAX_NAME_LEN
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notes",
          MAX_NOTES_LEN
        );
        if (input.lines.length === 0) {
          return yield* new ValidationError({
            message: "At least one material line is required for a benchmark",
          });
        }

        const materials = yield* loadActiveMaterials;
        const materialsById = new Map(materials.map((m) => [m.id, m]));

        const scored = scoreVisionBenchmark(input.lines, materialsById);
        const hasVerified = input.lines.some(
          (line) => line.actualQtyMillis > 0
        );
        const status = hasVerified ? "verified" : "estimate_only";
        const benchmarkId = yield* makeId("vb");
        const createdAt = yield* nowIso;

        const preparedLines: Array<{
          readonly id: string;
          readonly materialId: string | null;
          readonly materialName: string;
          readonly unit: MaterialUnit;
          readonly estimatedQtyMillis: number;
          readonly actualQtyMillis: number;
          readonly confidence: number;
          readonly reasoning: string;
        }> = [];

        for (const line of input.lines) {
          const lineId = yield* makeId("vbl");
          const materialName = yield* requireTrimmed(
            line.materialName,
            "Material name",
            MAX_NAME_LEN
          );
          const reasoning = yield* optionalTrimmed(
            line.reasoning,
            "Reasoning",
            MAX_NOTES_LEN
          );
          preparedLines.push({
            id: lineId,
            materialId: line.materialId,
            materialName,
            unit: line.unit,
            estimatedQtyMillis: Math.max(
              0,
              Math.round(line.estimatedQtyMillis)
            ),
            actualQtyMillis: Math.max(0, Math.round(line.actualQtyMillis)),
            confidence: Math.max(0, Math.min(1, line.confidence)),
            reasoning,
          });
        }

        yield* withD1Client(getDb, (sql) => {
          const stmts = [
            sql`
              INSERT INTO vision_benchmarks (
                id, design_id, design_name, provider, model, status,
                overall_exact_match_pct, overall_mape_pct, recall_pct, precision_pct,
                estimated_cost_micros, actual_cost_micros, notes, created_at
              ) VALUES (
                ${benchmarkId}, ${input.designId}, ${designName}, ${input.provider}, ${input.model},
                ${status}, ${scored.exactMatchPct}, ${scored.mapePct}, ${scored.recallPct}, ${scored.precisionPct},
                ${scored.estimatedCostMicros}, ${scored.actualCostMicros}, ${notes}, ${createdAt}
              )
            `,
          ];
          for (const line of preparedLines) {
            stmts.push(
              sql`
                INSERT INTO vision_benchmark_lines (
                  id, benchmark_id, material_id, material_name, unit,
                  estimated_qty_millis, actual_qty_millis, confidence, reasoning
                ) VALUES (
                  ${line.id}, ${benchmarkId}, ${line.materialId}, ${line.materialName}, ${line.unit},
                  ${line.estimatedQtyMillis}, ${line.actualQtyMillis}, ${line.confidence}, ${line.reasoning}
                )
              `
            );
          }
          return sql.batch(stmts);
        });

        return {
          id: benchmarkId,
          designId: input.designId,
          designName,
          provider: input.provider,
          model: input.model,
          status,
          overallExactMatchPct: scored.exactMatchPct,
          overallMapePct: scored.mapePct,
          recallPct: scored.recallPct,
          precisionPct: scored.precisionPct,
          estimatedCostMicros: scored.estimatedCostMicros,
          actualCostMicros: scored.actualCostMicros,
          notes,
          createdAt,
          lines: preparedLines.map((line) => ({
            ...line,
            benchmarkId,
          })),
        };
      }),

    listVisionBenchmarks: withD1Client(getDb, (sql) =>
      Effect.gen(function* () {
        const rows = yield* sql<VisionBenchmarkRow>`
          SELECT id, design_id, design_name, provider, model, status,
                 overall_exact_match_pct, overall_mape_pct, recall_pct, precision_pct,
                 estimated_cost_micros, actual_cost_micros, notes, created_at
          FROM vision_benchmarks
          ORDER BY created_at DESC, id DESC
          LIMIT 50
        `;
        const lineRows =
          rows.length > 0
            ? yield* sql<VisionBenchmarkLineRow>`
                SELECT vbl.id, vbl.benchmark_id, vbl.material_id, vbl.material_name, vbl.unit,
                       vbl.estimated_qty_millis, vbl.actual_qty_millis, vbl.confidence, vbl.reasoning
                FROM vision_benchmark_lines vbl
                INNER JOIN vision_benchmarks vb ON vb.id = vbl.benchmark_id
                ORDER BY vb.created_at DESC, vbl.id ASC
              `
            : [];

        const linesByBenchmark = new Map<string, Array<VisionBenchmarkLine>>();
        for (const lr of lineRows) {
          const line = mapBenchmarkLineRow(lr);
          const list = linesByBenchmark.get(line.benchmarkId);
          if (list) {
            list.push(line);
          } else {
            linesByBenchmark.set(line.benchmarkId, [line]);
          }
        }

        const benchmarks: Array<VisionBenchmarkRecord> = rows.map((row) => ({
          id: row.id,
          designId: row.design_id,
          designName: row.design_name,
          provider: decodeVisionProvider(row.provider),
          model: row.model,
          status: decodeBenchmarkStatus(row.status),
          overallExactMatchPct: row.overall_exact_match_pct,
          overallMapePct: row.overall_mape_pct,
          recallPct: row.recall_pct,
          precisionPct: row.precision_pct,
          estimatedCostMicros: row.estimated_cost_micros,
          actualCostMicros: row.actual_cost_micros,
          notes: row.notes,
          createdAt: row.created_at,
          lines: linesByBenchmark.get(row.id) ?? [],
        }));

        const verified = benchmarks.filter((b) => b.status === "verified");
        const avgOf = (
          picker: (b: VisionBenchmarkRecord) => number | null
        ): number | null => {
          const vals = verified
            .map(picker)
            .filter((v): v is number => v !== null);
          if (vals.length === 0) return null;
          const sum = vals.reduce((acc, v) => acc + v, 0);
          return Math.round((sum / vals.length) * 10) / 10;
        };

        return {
          summary: {
            totalBenchmarks: benchmarks.length,
            verifiedCount: verified.length,
            avgExactMatchPct: avgOf((b) => b.overallExactMatchPct),
            avgMapePct: avgOf((b) => b.overallMapePct),
            avgRecallPct: avgOf((b) => b.recallPct),
            avgPrecisionPct: avgOf((b) => b.precisionPct),
          },
          benchmarks,
        };
      })
    ),
  };
};

export class Db extends Context.Service<Db, DbService>()("Db") {
  static readonly fromD1 = (db: D1Database): Layer.Layer<Db> =>
    Layer.succeed(
      Db,
      makeD1Service(() => Effect.succeed(db))
    );

  static readonly cloudflareLayer: Layer.Layer<Db> = Layer.succeed(
    Db,
    makeD1Service(() =>
      Effect.gen(function* () {
        const db = yield* Effect.promise(async () => await readDbBinding());
        if (!db) {
          return yield* new DbUnavailableError({
            message: "D1 binding DB is not available",
          });
        }
        return db;
      })
    )
  );
}
