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
  COPY_ERRORS,
  COPY_FALLBACKS,
  formatMaxLengthError,
  formatMergedNotesOverflowError,
  formatNonNegativeIntError,
  formatPositiveIntError,
  formatRequiredFieldError,
} from "../copy/esAr.ts";
import {
  computeBatchPlan,
  computeDesignForecast,
  type BatchTarget,
} from "../domain/forecast.ts";
import { listRecentMonthKeys } from "../domain/sales.ts";
import {
  ALLOWED_DESIGN_PHOTO_MIME_TYPES,
  BUILT_IN_DESIGN_CATEGORY_LABELS,
  BuildStatusSchema,
  CUSTOM_DESIGN_CATEGORY_VALUE,
  CUSTOM_SUPPLIER_VALUE,
  DESIGN_CATEGORIES,
  DesignCategorySchema,
  FinishedStockAdjustmentKindSchema,
  MAX_CODE_LEN,
  MAX_DESIGN_PHOTOS,
  MAX_DESIGN_TYPE_LEN,
  MAX_NAME_LEN,
  MAX_NOTES_LEN,
  MaterialCategorySchema,
  CommissionKindSchema,
  CommissionStatusSchema,
  MaterialUnitSchema,
  SaleChannelSchema,
  SaleStatusSchema,
  SaleStockSourceSchema,
  ShopExpenseCategorySchema,
  StockMovementKindSchema,
  computeLineCostMicros,
  type BatchPlanResult,
  type BuildMaterialSnapshot,
  type BuildRecord,
  type CommissionKind,
  type CommissionMaterial,
  type CommissionRecord,
  type Design,
  type DesignCategory,
  type DesignForecast,
  type DesignPhoto,
  type DesignSalesTotal,
  type DesignWithRecipe,
  type ExpensesDailyPoint,
  type ExpensesMonthlyRollup,
  type FinishedStockAdjustment,
  type LocalStockTransfer,
  type LocalTransferDirection,
  type Material,
  type MaterialCategory,
  type MaterialPriceHistory,
  type MaterialPurchasesMonthlyRollup,
  type MaterialUnit,
  type RecipeLine,
  type SaleChannel,
  type SaleRecord,
  type SalesDailyProfitPoint,
  type SalesMonthlyRollup,
  type ShopExpense,
  type ShopExpenseCategory,
  type StockMovement,
} from "../domain/types.ts";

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

export class InsufficientFinishedStockError extends Schema.TaggedError<
  InsufficientFinishedStockError,
  { readonly brand: unique symbol }
>()("InsufficientFinishedStockError", {
  message: Schema.String,
  designId: Schema.String,
  availableQty: Schema.Finite,
  requestedQty: Schema.Finite,
}) {}

export class SaleAlreadyVoidedError extends Schema.TaggedError<
  SaleAlreadyVoidedError,
  { readonly brand: unique symbol }
>()("SaleAlreadyVoidedError", {
  id: Schema.String,
  message: Schema.String,
}) {}

export class CommissionStateError extends Schema.TaggedError<
  CommissionStateError,
  { readonly brand: unique symbol }
>()("CommissionStateError", {
  id: Schema.String,
  message: Schema.String,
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

export interface ReplaceMaterialDesignQuantityInput {
  readonly designId: string;
  readonly qtyPerUnitMillis: number;
}

export interface ReplaceAndDeleteMaterialInput {
  readonly replacementMaterialId: string;
  readonly designQuantities?:
    | ReadonlyArray<ReplaceMaterialDesignQuantityInput>
    | undefined;
}

export interface ReplaceAndDeleteMaterialResult {
  readonly deletedId: string;
  readonly deletedName: string;
  readonly replacementMaterialId: string;
  readonly replacementMaterialName: string;
  readonly replacedDesignCount: number;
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

export interface RecordSaleInput {
  readonly designId: string;
  readonly quantitySold: number;
  readonly channel: SaleChannel;
  readonly stockSource?: "studio" | "local" | undefined;
  readonly clientName?: string | undefined;
  readonly unitPriceMicros: number;
  readonly notes?: string | undefined;
}

export interface LocalTransferItemInput {
  readonly designId: string;
  readonly quantity: number;
}

export interface TransferLocalStockInput {
  readonly direction: LocalTransferDirection;
  readonly items: ReadonlyArray<LocalTransferItemInput>;
  readonly notes?: string | undefined;
}

export interface TransferLocalStockResult {
  readonly transfers: ReadonlyArray<LocalStockTransfer>;
}

export interface CommissionMaterialInput {
  readonly materialId: string;
  readonly qtyMillis: number;
}

export interface CreateCommissionInput {
  readonly clientName: string;
  readonly kind: CommissionKind;
  readonly designId?: string | null | undefined;
  readonly title?: string | undefined;
  readonly quantity?: number | undefined;
  readonly unitPriceMicros: number;
  readonly manualCostMicros?: number | undefined;
  readonly materials?: ReadonlyArray<CommissionMaterialInput> | undefined;
  readonly notes?: string | undefined;
}

export interface DeliverCommissionInput {
  readonly unitPriceMicros?: number | undefined;
  readonly notes?: string | undefined;
}

export interface DeliverCommissionResult {
  readonly commission: CommissionRecord;
  readonly sale: SaleRecord;
}

export interface CreateExpenseInput {
  readonly title: string;
  readonly amountMicros: number;
  readonly category?: ShopExpenseCategory | undefined;
  readonly notes?: string | undefined;
}

export interface AdjustFinishedStockInput {
  readonly deltaQty: number;
  readonly notes?: string | undefined;
}

export interface AdjustFinishedStockResult {
  readonly design: DesignWithRecipe;
  readonly adjustment: FinishedStockAdjustment;
}

export interface ListSalesOptions {
  readonly limit?: number | undefined;
  readonly monthKey?: string | undefined;
  readonly channel?: SaleChannel | undefined;
  readonly cursorSoldAt?: string | undefined;
  readonly cursorId?: string | undefined;
}

export interface ListSalesResult {
  readonly sales: ReadonlyArray<SaleRecord>;
  readonly hasMore: boolean;
}

export interface SalesAggregatesResult {
  readonly monthlyRollups: ReadonlyArray<SalesMonthlyRollup>;
  readonly designTotals: ReadonlyArray<DesignSalesTotal>;
  readonly dailyProfitSeries: ReadonlyArray<SalesDailyProfitPoint>;
  readonly expensesMonthlyRollups: ReadonlyArray<ExpensesMonthlyRollup>;
  readonly expensesDailySeries: ReadonlyArray<ExpensesDailyPoint>;
  readonly materialPurchasesMonthlyRollups: ReadonlyArray<MaterialPurchasesMonthlyRollup>;
  readonly serverNowIso: string;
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

export interface WorkspaceDbSnapshot {
  readonly serverNowIso: string;
  readonly materials: ReadonlyArray<Material>;
  readonly designs: ReadonlyArray<DesignWithRecipe>;
  readonly customDesignTypes: ReadonlyArray<string>;
  readonly suppliers: ReadonlyArray<string>;
  readonly forecasts: ReadonlyArray<DesignForecast>;
  readonly lowStockMaterials: ReadonlyArray<Material>;
  readonly recentBuilds: ReadonlyArray<BuildRecord>;
  readonly sales: ReadonlyArray<SaleRecord>;
  readonly salesHasMore: boolean;
  readonly salesMonthlyRollups: ReadonlyArray<SalesMonthlyRollup>;
  readonly salesDesignTotals: ReadonlyArray<DesignSalesTotal>;
  readonly salesDailyProfitSeries: ReadonlyArray<SalesDailyProfitPoint>;
  readonly expensesMonthlyRollups: ReadonlyArray<ExpensesMonthlyRollup>;
  readonly expensesDailySeries: ReadonlyArray<ExpensesDailyPoint>;
  readonly materialPurchasesMonthlyRollups: ReadonlyArray<MaterialPurchasesMonthlyRollup>;
  readonly commissions: ReadonlyArray<CommissionRecord>;
  readonly expenses: ReadonlyArray<ShopExpense>;
  readonly expensesHasMore: boolean;
}

export interface MaterialHistoryResult {
  readonly material: Material;
  readonly priceHistory: ReadonlyArray<MaterialPriceHistory>;
  readonly movements: ReadonlyArray<StockMovement>;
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
  readonly replaceAndDeleteMaterial: (
    id: string,
    input: ReplaceAndDeleteMaterialInput
  ) => Effect.Effect<
    ReplaceAndDeleteMaterialResult,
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

  readonly getWorkspaceSnapshot: Effect.Effect<WorkspaceDbSnapshot, DbError>;
  readonly getForecastSnapshot: Effect.Effect<ForecastSnapshot, DbError>;
  readonly computeBatchPlan: (
    targets: ReadonlyArray<BatchTarget>
  ) => Effect.Effect<BatchPlanResult, DbError>;
  readonly listBuilds: (
    limit?: number,
    cursor?: Pick<BuildRecord, "builtAt" | "id">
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
    | DbError
    | NotFoundError
    | BuildAlreadyVoidedError
    | InsufficientFinishedStockError
  >;

  readonly listSales: (
    options?: ListSalesOptions
  ) => Effect.Effect<ListSalesResult, DbError>;
  readonly getSalesAggregates: Effect.Effect<SalesAggregatesResult, DbError>;
  readonly recordSale: (
    input: RecordSaleInput
  ) => Effect.Effect<
    SaleRecord,
    DbError | ValidationError | NotFoundError | InsufficientFinishedStockError
  >;
  readonly voidSale: (
    saleId: string
  ) => Effect.Effect<
    SaleRecord,
    DbError | NotFoundError | SaleAlreadyVoidedError
  >;
  readonly adjustFinishedStock: (
    designId: string,
    input: AdjustFinishedStockInput
  ) => Effect.Effect<
    AdjustFinishedStockResult,
    DbError | ValidationError | NotFoundError | InsufficientFinishedStockError
  >;
  readonly transferLocalStock: (
    input: TransferLocalStockInput
  ) => Effect.Effect<
    TransferLocalStockResult,
    DbError | ValidationError | NotFoundError | InsufficientFinishedStockError
  >;
  readonly listCommissions: (options?: {
    readonly includeClosed?: boolean | undefined;
  }) => Effect.Effect<ReadonlyArray<CommissionRecord>, DbError>;
  readonly createCommission: (
    input: CreateCommissionInput
  ) => Effect.Effect<
    CommissionRecord,
    DbError | ValidationError | NotFoundError
  >;
  readonly buildCommission: (
    commissionId: string
  ) => Effect.Effect<
    CommissionRecord,
    | DbError
    | ValidationError
    | NotFoundError
    | CommissionStateError
    | InsufficientStockError
  >;
  readonly deliverCommission: (
    commissionId: string,
    input?: DeliverCommissionInput
  ) => Effect.Effect<
    DeliverCommissionResult,
    DbError | ValidationError | NotFoundError | CommissionStateError
  >;
  readonly cancelCommission: (
    commissionId: string
  ) => Effect.Effect<
    CommissionRecord,
    DbError | NotFoundError | CommissionStateError
  >;
  readonly listExpenses: (options?: {
    readonly monthKey?: string;
    readonly limit?: number;
    readonly cursorIncurredAt?: string;
    readonly cursorId?: string;
  }) => Effect.Effect<
    {
      readonly expenses: ReadonlyArray<ShopExpense>;
      readonly hasMore: boolean;
    },
    DbError
  >;
  readonly createExpense: (
    input: CreateExpenseInput
  ) => Effect.Effect<ShopExpense, DbError | ValidationError>;
  readonly voidExpense: (
    expenseId: string
  ) => Effect.Effect<ShopExpense, DbError | NotFoundError>;
}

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
  readonly finished_stock_qty: number;
  readonly local_stock_qty: number;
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

const mergeRecipeLineNotes = (
  existingNotes: string,
  incomingNotes: string
): string => {
  if (existingNotes.trim().length === 0) return incomingNotes;
  if (incomingNotes.trim().length === 0 || existingNotes === incomingNotes) {
    return existingNotes;
  }
  return `${existingNotes} · ${incomingNotes}`;
};

interface ReplaceReferencingDesignRow {
  readonly design_id: string;
  readonly design_name: string;
  readonly old_qty_per_unit_millis: number;
  readonly old_notes: string;
  readonly existing_target_qty_per_unit_millis: number | null;
  readonly existing_target_notes: string | null;
}

interface BuildRow {
  readonly id: string;
  readonly design_id: string;
  readonly design_name: string;
  readonly quantity_built: number;
  readonly finished_stock_added: number;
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

interface SaleRow {
  readonly id: string;
  readonly design_id: string;
  readonly design_name: string;
  readonly quantity_sold: number;
  readonly channel: string;
  readonly stock_source: string;
  readonly commission_id: string | null;
  readonly client_name: string;
  readonly is_custom: number;
  readonly unit_price_micros: number;
  readonly total_revenue_micros: number;
  readonly unit_cost_micros: number;
  readonly total_cost_micros: number;
  readonly status: string;
  readonly notes: string;
  readonly sold_at: string;
  readonly voided_at: string | null;
}

interface SalesDailyProfitRow {
  readonly day_key: string;
  readonly month_key: string;
  readonly sold_qty: number;
  readonly direct_revenue_micros: number;
  readonly direct_cost_micros: number;
  readonly wholesale_revenue_micros: number;
  readonly wholesale_cost_micros: number;
}

interface ExpensesMonthlyRollupRow {
  readonly month_key: string;
  readonly expense_count: number;
  readonly total_amount_micros: number;
}

interface ExpensesDailyRow {
  readonly day_key: string;
  readonly month_key: string;
  readonly total_amount_micros: number;
}

interface LocalStockTransferRow {
  readonly id: string;
  readonly design_id: string;
  readonly design_name: string;
  readonly direction: string;
  readonly quantity: number;
  readonly studio_balance_after: number;
  readonly local_balance_after: number;
  readonly notes: string;
  readonly created_at: string;
}

interface MaterialPurchasesMonthlyRollupRow {
  readonly month_key: string;
  readonly purchase_count: number;
  readonly total_cost_micros: number;
}

interface CommissionRow {
  readonly id: string;
  readonly client_name: string;
  readonly kind: string;
  readonly design_id: string | null;
  readonly title: string;
  readonly quantity: number;
  readonly unit_price_micros: number;
  readonly total_price_micros: number;
  readonly estimated_cost_micros: number;
  readonly built_cost_micros: number | null;
  readonly materials_deducted: number;
  readonly status: string;
  readonly sale_id: string | null;
  readonly notes: string;
  readonly created_at: string;
  readonly ready_at: string | null;
  readonly delivered_at: string | null;
  readonly cancelled_at: string | null;
}

interface CommissionMaterialRow {
  readonly commission_id: string;
  readonly material_id: string;
  readonly material_name: string;
  readonly unit: string;
  readonly qty_millis: number;
  readonly unit_cost_micros: number;
}

interface ShopExpenseRow {
  readonly id: string;
  readonly title: string;
  readonly amount_micros: number;
  readonly category: string;
  readonly notes: string;
  readonly incurred_at: string;
  readonly status: string;
  readonly voided_at: string | null;
}

interface FinishedStockAdjustmentRow {
  readonly id: string;
  readonly design_id: string;
  readonly design_name: string;
  readonly kind: string;
  readonly delta_qty: number;
  readonly balance_after: number;
  readonly reference_id: string | null;
  readonly notes: string;
  readonly created_at: string;
}

interface SalesMonthlyRollupRow {
  readonly month_key: string;
  readonly channel: string;
  readonly sale_count: number;
  readonly units_sold: number;
  readonly revenue_micros: number;
  readonly cost_micros: number;
}

interface DesignSalesTotalRow {
  readonly design_id: string;
  readonly sold_qty: number;
  readonly sold_revenue_micros: number;
  readonly sold_cost_micros: number;
}

const decodeMaterialCategory = Schema.decodeUnknownSync(MaterialCategorySchema);
const decodeMaterialUnit = Schema.decodeUnknownSync(MaterialUnitSchema);
const MAX_DESIGN_PHOTO_BYTES = 600_000;
const decodeDesignCategory = Schema.decodeUnknownSync(DesignCategorySchema);
const decodeMovementKind = Schema.decodeUnknownSync(StockMovementKindSchema);
const decodeBuildStatus = Schema.decodeUnknownSync(BuildStatusSchema);
const decodeSaleChannel = Schema.decodeUnknownSync(SaleChannelSchema);
const decodeSaleStatus = Schema.decodeUnknownSync(SaleStatusSchema);
const decodeSaleStockSource = Schema.decodeUnknownSync(SaleStockSourceSchema);
const decodeCommissionKind = Schema.decodeUnknownSync(CommissionKindSchema);
const decodeCommissionStatus = Schema.decodeUnknownSync(CommissionStatusSchema);
const decodeShopExpenseCategory = Schema.decodeUnknownSync(
  ShopExpenseCategorySchema
);
const decodeFinishedStockAdjKind = Schema.decodeUnknownSync(
  FinishedStockAdjustmentKindSchema
);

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
  finishedStockQty: row.finished_stock_qty,
  localStockQty: row.local_stock_qty,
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
          message: COPY_ERRORS.photoTooLarge,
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

const mapSaleRow = (row: SaleRow): SaleRecord => ({
  id: row.id,
  designId: row.design_id,
  designName: row.design_name,
  quantitySold: row.quantity_sold,
  channel: decodeSaleChannel(row.channel),
  stockSource: decodeSaleStockSource(row.stock_source),
  commissionId: row.commission_id,
  clientName: row.client_name,
  isCustom: row.is_custom === 1,
  unitPriceMicros: row.unit_price_micros,
  totalRevenueMicros: row.total_revenue_micros,
  unitCostMicros: row.unit_cost_micros,
  totalCostMicros: row.total_cost_micros,
  status: decodeSaleStatus(row.status),
  notes: row.notes,
  soldAt: row.sold_at,
  voidedAt: row.voided_at,
});

const mapCommissionMaterialRow = (
  row: CommissionMaterialRow
): CommissionMaterial => ({
  commissionId: row.commission_id,
  materialId: row.material_id,
  materialName: row.material_name,
  unit: decodeMaterialUnit(row.unit),
  qtyMillis: row.qty_millis,
  unitCostMicros: row.unit_cost_micros,
});

const mapCommissionRow = (
  row: CommissionRow,
  materials: ReadonlyArray<CommissionMaterial>
): CommissionRecord => ({
  id: row.id,
  clientName: row.client_name,
  kind: decodeCommissionKind(row.kind),
  designId: row.design_id,
  title: row.title,
  quantity: row.quantity,
  unitPriceMicros: row.unit_price_micros,
  totalPriceMicros: row.total_price_micros,
  estimatedCostMicros: row.estimated_cost_micros,
  builtCostMicros: row.built_cost_micros,
  materialsDeducted: row.materials_deducted === 1,
  status: decodeCommissionStatus(row.status),
  saleId: row.sale_id,
  notes: row.notes,
  createdAt: row.created_at,
  readyAt: row.ready_at,
  deliveredAt: row.delivered_at,
  cancelledAt: row.cancelled_at,
  materials: [...materials],
});

const mapShopExpenseRow = (row: ShopExpenseRow): ShopExpense => ({
  id: row.id,
  title: row.title,
  amountMicros: row.amount_micros,
  category: decodeShopExpenseCategory(row.category),
  notes: row.notes,
  incurredAt: row.incurred_at,
  status: decodeSaleStatus(row.status),
  voidedAt: row.voided_at,
});

const mapFinishedStockAdjustmentRow = (
  row: FinishedStockAdjustmentRow
): FinishedStockAdjustment => ({
  id: row.id,
  designId: row.design_id,
  designName: row.design_name,
  kind: decodeFinishedStockAdjKind(row.kind),
  deltaQty: row.delta_qty,
  balanceAfter: row.balance_after,
  referenceId: row.reference_id,
  notes: row.notes,
  createdAt: row.created_at,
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
      new ValidationError({ message: formatRequiredFieldError(label) })
    );
  }
  if (trimmed.length > maxLen) {
    return Effect.fail(
      new ValidationError({
        message: formatMaxLengthError(label, maxLen),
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
        message: formatMaxLengthError(label, maxLen),
      })
    );
  }
  return Effect.succeed(trimmed);
};

const MAX_MONEY_MICROS = 10_000_000_000_000;

const requireSafeMoneyMicros = (
  value: number,
  message: string,
  min = 0
): Effect.Effect<number, ValidationError> => {
  if (!Number.isSafeInteger(value) || value < min || value > MAX_MONEY_MICROS) {
    return Effect.fail(new ValidationError({ message }));
  }
  return Effect.succeed(value);
};

const requireNonNegativeInt = (
  value: number,
  label: string
): Effect.Effect<number, ValidationError> => {
  if (!Number.isSafeInteger(value) || value < 0) {
    return Effect.fail(
      new ValidationError({
        message: formatNonNegativeIntError(label),
      })
    );
  }
  return Effect.succeed(value);
};

const requirePositiveInt = (
  value: number,
  label: string
): Effect.Effect<number, ValidationError> => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    return Effect.fail(
      new ValidationError({ message: formatPositiveIntError(label) })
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

const mergeCustomDesignTypes = (
  typeRows: ReadonlyArray<DesignTypeRow>,
  designCategoryRows: ReadonlyArray<DesignCategoryRow>
): ReadonlyArray<string> => {
  const builtInLower = new Set<string>();
  for (const [k, label] of Object.entries(BUILT_IN_DESIGN_CATEGORY_LABELS)) {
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
};

const mergeSuppliers = (
  supplierRows: ReadonlyArray<SupplierRow>,
  materialRows: ReadonlyArray<MaterialSupplierRow>
): ReadonlyArray<string> => {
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
};

const mapBuildsWithSnapshots = (
  buildRows: ReadonlyArray<BuildRow>,
  snapshotRows: ReadonlyArray<BuildSnapshotRow>
): ReadonlyArray<BuildRecord> => {
  if (buildRows.length === 0) return [];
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
    finishedStockAdded: row.finished_stock_added,
    totalCostMicros: row.total_cost_micros,
    status: decodeBuildStatus(row.status),
    notes: row.notes,
    builtAt: row.built_at,
    voidedAt: row.voided_at,
    snapshots: byBuild.get(row.id) ?? [],
  }));
};

const mapCommissionsWithMaterials = (
  rows: ReadonlyArray<CommissionRow>,
  matRows: ReadonlyArray<CommissionMaterialRow>
): ReadonlyArray<CommissionRecord> => {
  if (rows.length === 0) return [];
  const matsByCommission = new Map<string, Array<CommissionMaterial>>();
  for (const mr of matRows) {
    const mapped = mapCommissionMaterialRow(mr);
    const list = matsByCommission.get(mapped.commissionId);
    if (list) {
      list.push(mapped);
    } else {
      matsByCommission.set(mapped.commissionId, [mapped]);
    }
  }
  return rows.map((row) =>
    mapCommissionRow(row, matsByCommission.get(row.id) ?? [])
  );
};

const mapSalesAggregatesResult = (
  serverNowIso: string,
  monthlyRows: ReadonlyArray<SalesMonthlyRollupRow>,
  designRows: ReadonlyArray<DesignSalesTotalRow>,
  dailyRows: ReadonlyArray<SalesDailyProfitRow>,
  expenseRows: ReadonlyArray<ExpensesMonthlyRollupRow>,
  expenseDailyRows: ReadonlyArray<ExpensesDailyRow>,
  purchaseRows: ReadonlyArray<MaterialPurchasesMonthlyRollupRow>
): SalesAggregatesResult => ({
  monthlyRollups: monthlyRows.map((row) => ({
    monthKey: row.month_key,
    channel: decodeSaleChannel(row.channel),
    saleCount: row.sale_count,
    unitsSold: row.units_sold,
    revenueMicros: row.revenue_micros,
    costMicros: row.cost_micros,
  })),
  designTotals: designRows.map((row) => ({
    designId: row.design_id,
    soldQty: row.sold_qty,
    soldRevenueMicros: row.sold_revenue_micros,
    soldCostMicros: row.sold_cost_micros,
  })),
  dailyProfitSeries: dailyRows.map((row) => ({
    dayKey: row.day_key,
    monthKey: row.month_key,
    soldQty: row.sold_qty,
    directRevenueMicros: row.direct_revenue_micros,
    directCostMicros: row.direct_cost_micros,
    wholesaleRevenueMicros: row.wholesale_revenue_micros,
    wholesaleCostMicros: row.wholesale_cost_micros,
  })),
  expensesMonthlyRollups: expenseRows.map((row) => ({
    monthKey: row.month_key,
    expenseCount: row.expense_count,
    totalAmountMicros: row.total_amount_micros,
  })),
  expensesDailySeries: expenseDailyRows.map((row) => ({
    dayKey: row.day_key,
    monthKey: row.month_key,
    totalAmountMicros: row.total_amount_micros,
  })),
  materialPurchasesMonthlyRollups: purchaseRows.map((row) => ({
    monthKey: row.month_key,
    purchaseCount: row.purchase_count,
    totalCostMicros: row.total_cost_micros,
  })),
  serverNowIso,
});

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

  const loadMaterialsByIds = (ids: ReadonlyArray<string>) => {
    const uniqueIds = [...new Set(ids.filter((id) => id.length > 0))];
    if (uniqueIds.length === 0) {
      return Effect.succeed<ReadonlyArray<Material>>([]);
    }
    const chunks: Array<ReadonlyArray<string>> = [];
    for (let i = 0; i < uniqueIds.length; i += 80) {
      chunks.push(uniqueIds.slice(i, i + 80));
    }
    return withD1Client(getDb, (sql) =>
      Effect.gen(function* () {
        const collected: Array<Material> = [];
        for (const chunk of chunks) {
          const rows = yield* sql<MaterialRow>`
            SELECT m.id, m.name, m.category, m.supplier_name, m.supplier_code, m.unit,
                   m.stock_qty_millis, m.low_stock_threshold_millis, m.current_unit_cost_micros,
                   m.currency, m.notes, m.created_at, m.updated_at, m.archived_at,
                   mp.id AS photo_id
            FROM materials m
            LEFT JOIN material_photos mp ON mp.material_id = m.id
            WHERE ${sql.in("m.id", chunk)}
          `;
          for (const row of rows) {
            collected.push(mapMaterialRow(row));
          }
        }
        return collected;
      })
    );
  };

  const loadMaterialsForRecipes = (
    activeMaterials: ReadonlyArray<Material>,
    recipeLines: ReadonlyArray<RecipeLine>
  ) =>
    Effect.gen(function* () {
      const seen = new Set(activeMaterials.map((m) => m.id));
      const missingIds: Array<string> = [];
      for (const line of recipeLines) {
        if (!seen.has(line.materialId)) {
          seen.add(line.materialId);
          missingIds.push(line.materialId);
        }
      }
      if (missingIds.length === 0) return activeMaterials;
      const extra = yield* loadMaterialsByIds(missingIds);
      return [
        ...activeMaterials,
        ...extra.filter((m) => m.archivedAt === null),
      ];
    });

  const loadActiveDesigns = withD1Client(getDb, (sql) =>
    Effect.gen(function* () {
      const rows = yield* sql<DesignRow>`
        SELECT id, name, sku, category, wholesale_price_micros, retail_price_micros, finished_stock_qty, local_stock_qty, notes, created_at, updated_at, archived_at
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

  const loadCustomDesignTypes = withD1Client(getDb, (sql) =>
    Effect.gen(function* () {
      const [typeRows, designCategoryRows] = yield* sql.batch([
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
      return mergeCustomDesignTypes(typeRows, designCategoryRows);
    })
  );

  const loadSuppliers = withD1Client(getDb, (sql) =>
    Effect.gen(function* () {
      const [supplierRows, materialRows] = yield* sql.batch([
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
      return mergeSuppliers(supplierRows, materialRows);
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

  const resolveCustomCommissionMaterials = (
    commissionId: string,
    lines: ReadonlyArray<CommissionMaterialInput>,
    manualCost: number
  ) =>
    Effect.gen(function* () {
      const merged = new Map<string, number>();
      for (const line of lines) {
        if (!Number.isInteger(line.qtyMillis) || line.qtyMillis <= 0) {
          return yield* new ValidationError({
            message: "La cantidad de cada insumo debe ser mayor a cero.",
          });
        }
        merged.set(
          line.materialId,
          (merged.get(line.materialId) ?? 0) + line.qtyMillis
        );
      }

      const resolvedMaterials: Array<CommissionMaterial> = [];
      let materialsCostMicros = 0;
      for (const [materialId, qtyMillis] of merged.entries()) {
        const mat = yield* getMaterialEffect(materialId);
        if (mat.archivedAt !== null) {
          return yield* new NotFoundError({
            entity: "Material",
            id: materialId,
          });
        }
        materialsCostMicros += computeLineCostMicros(
          qtyMillis,
          mat.currentUnitCostMicros
        );
        resolvedMaterials.push({
          commissionId,
          materialId: mat.id,
          materialName: mat.name,
          unit: mat.unit,
          qtyMillis,
          unitCostMicros: mat.currentUnitCostMicros,
        });
      }

      yield* requireSafeMoneyMicros(
        manualCost,
        "El costo estimado de insumos debe estar entre 0 y el límite permitido."
      );
      const estimatedCostMicros =
        resolvedMaterials.length > 0 ? materialsCostMicros : manualCost;
      yield* requireSafeMoneyMicros(
        estimatedCostMicros,
        "El costo estimado de insumos excede el límite permitido."
      );
      return { resolvedMaterials, estimatedCostMicros };
    });

  const getDesignWithRecipeEffect = (id: string) =>
    Effect.gen(function* () {
      const [designOpt, recipeRows, photos] = yield* withD1Client(
        getDb,
        (sql) =>
          Effect.gen(function* () {
            const [dRows, rRows, pRows] = yield* sql.batch([
              sql<DesignRow>`
                SELECT id, name, sku, category, wholesale_price_micros, retail_price_micros, finished_stock_qty, local_stock_qty, notes, created_at, updated_at, archived_at
                FROM designs
                WHERE id = ${id}
                LIMIT 1
              `,
              sql<RecipeLineRow>`
                SELECT design_id, material_id, qty_per_unit_millis, notes
                FROM recipe_lines
                WHERE design_id = ${id}
                ORDER BY material_id ASC
              `,
              sql<DesignPhotoMetaRow>`
                SELECT id, design_id, mime_type, sort_order, created_at
                FROM design_photos
                WHERE design_id = ${id}
                ORDER BY sort_order ASC, created_at ASC
              `,
            ]);
            return [
              dRows[0] ? Option.some(mapDesignRow(dRows[0])) : Option.none(),
              rRows.map(mapRecipeLineRow),
              pRows.map(mapDesignPhotoMetaRow),
            ] as const;
          })
      );
      const materials = yield* loadMaterialsByIds(
        recipeRows.map((line) => line.materialId)
      );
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
          "Insumo",
          100
        );
        if (seen.has(materialId)) {
          return yield* new ValidationError({
            message: COPY_ERRORS.duplicateRecipeMaterial,
          });
        }
        seen.add(materialId);
        const qtyPerUnitMillis = yield* requirePositiveInt(
          line.qtyPerUnitMillis,
          "Cantidad por pieza"
        );
        const notes = yield* optionalTrimmed(
          line.notes,
          "Notas del insumo",
          MAX_NOTES_LEN
        );
        normalized.push({ materialId, qtyPerUnitMillis, notes });
      }

      if (normalized.length > 0) {
        const materials = yield* loadMaterialsByIds(
          normalized.map((line) => line.materialId)
        );
        const activeIds = new Set(
          materials.filter((m) => m.archivedAt === null).map((m) => m.id)
        );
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

  const listBuildsEffect = (
    limit = 30,
    cursor?: Pick<BuildRecord, "builtAt" | "id">
  ) =>
    withD1Client(getDb, (sql) =>
      Effect.gen(function* () {
        const safeLimit = Math.max(1, Math.min(limit, 100));
        const before = cursor
          ? sql`WHERE (built_at,id)<(${cursor.builtAt},${cursor.id})`
          : sql``;
        const [buildRows, snapshotRows] = yield* sql.batch([
          sql<BuildRow>`
            SELECT id, design_id, design_name, quantity_built, finished_stock_added, total_cost_micros,
                   status, notes, built_at, voided_at
            FROM builds ${before}
            ORDER BY built_at DESC, id DESC
            LIMIT ${safeLimit}
          `,
          sql<BuildSnapshotRow>`
            SELECT bms.build_id, bms.material_id, bms.material_name, bms.unit,
                   bms.qty_deducted_millis, bms.unit_cost_micros
            FROM build_material_snapshots bms
            INNER JOIN (
              SELECT id, built_at
              FROM builds ${before}
              ORDER BY built_at DESC, id DESC
              LIMIT ${safeLimit}
            ) b ON b.id = bms.build_id
            ORDER BY b.built_at DESC, bms.material_name ASC
          `,
        ]);
        return mapBuildsWithSnapshots(buildRows, snapshotRows);
      })
    );

  const getBuildByIdEffect = (buildId: string) =>
    withD1Client(getDb, (sql) =>
      Effect.gen(function* () {
        const rows = yield* sql<BuildRow>`
          SELECT id, design_id, design_name, quantity_built, finished_stock_added, total_cost_micros,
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
          finishedStockAdded: row.finished_stock_added,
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
          const rows = filter?.includeArchived
            ? yield* sql<MaterialRow>`
                SELECT m.id, m.name, m.category, m.supplier_name, m.supplier_code, m.unit,
                       m.stock_qty_millis, m.low_stock_threshold_millis, m.current_unit_cost_micros,
                       m.currency, m.notes, m.created_at, m.updated_at, m.archived_at,
                       mp.id AS photo_id
                FROM materials m
                LEFT JOIN material_photos mp ON mp.material_id = m.id
                ORDER BY m.name ASC
                LIMIT ${DEFAULT_LIMIT}
              `
            : yield* sql<MaterialRow>`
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
          "Nombre del insumo",
          MAX_NAME_LEN
        );
        const existingSuppliers = yield* loadSuppliers;
        const supplierName = yield* normalizeSupplierName(
          input.supplierName,
          existingSuppliers
        );
        const supplierCode = yield* optionalTrimmed(
          input.supplierCode,
          "Código del local",
          MAX_CODE_LEN
        );
        const stockQtyMillis = yield* requireNonNegativeInt(
          input.stockQtyMillis,
          "Stock inicial"
        );
        const lowStockThresholdMillis = yield* requireNonNegativeInt(
          input.lowStockThresholdMillis,
          "Aviso de stock bajo"
        );
        const currentUnitCostMicros = yield* requireNonNegativeInt(
          input.currentUnitCostMicros,
          "Precio por unidad"
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notas",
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
                  ${currentUnitCostMicros}, ${null}, ${""}, ${createdAt}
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
            "Nombre del insumo",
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
            "Código del local",
            MAX_CODE_LEN
          );
        }
        let { lowStockThresholdMillis } = existing;
        if (input.lowStockThresholdMillis !== undefined) {
          lowStockThresholdMillis = yield* requireNonNegativeInt(
            input.lowStockThresholdMillis,
            "Aviso de stock bajo"
          );
        }
        let { currentUnitCostMicros } = existing;
        if (input.currentUnitCostMicros !== undefined) {
          currentUnitCostMicros = yield* requireNonNegativeInt(
            input.currentUnitCostMicros,
            "Precio por unidad"
          );
        }
        let { notes } = existing;
        if (input.notes !== undefined) {
          notes = yield* optionalTrimmed(input.notes, "Notas", MAX_NOTES_LEN);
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
        const isArchivingMaterial = input.archived === true;
        if (isArchivingMaterial) {
          const activeCommissions = yield* withD1Client(
            getDb,
            (sql) =>
              sql<{ readonly title: string; readonly client_name: string }>`
              SELECT DISTINCT c.title, c.client_name
              FROM commissions c
              LEFT JOIN commission_materials cm ON cm.commission_id = c.id
              LEFT JOIN recipe_lines rl ON rl.design_id = c.design_id
              WHERE c.status IN (${"pending"}, ${"ready"})
                AND (
                  cm.material_id = ${id}
                  OR (c.kind = ${"catalog"} AND c.status = ${"pending"} AND rl.material_id = ${id})
                )
              ORDER BY c.created_at DESC
              LIMIT 5
            `
          );
          if (activeCommissions.length > 0) {
            const labels = activeCommissions
              .map((c) => `«${c.title}» (${c.client_name})`)
              .join(", ");
            return yield* new ValidationError({
              message: `No podés archivar este insumo porque está en un encargo activo (${labels}). Cancelá o entregá el encargo primero.`,
            });
          }
        }

        yield* withD1Client(getDb, (sql) => {
          let updateMaterialStmt = sql`
            UPDATE materials
            SET name = ${name},
                category = ${category},
                supplier_name = ${supplierName},
                supplier_code = ${supplierCode},
                unit = ${unit},
                low_stock_threshold_millis = ${lowStockThresholdMillis},
                current_unit_cost_micros = ${currentUnitCostMicros},
                notes = ${notes},
                updated_at = ${updatedAt}
            WHERE id = ${id}
          `;
          if (isArchivingMaterial) {
            updateMaterialStmt = sql`
              UPDATE materials
              SET name = CASE
                    WHEN EXISTS (
                      SELECT 1
                      FROM commissions c
                      LEFT JOIN commission_materials cm ON cm.commission_id = c.id
                      LEFT JOIN recipe_lines rl ON rl.design_id = c.design_id
                      WHERE c.status IN (${"pending"}, ${"ready"})
                        AND (
                          cm.material_id = materials.id
                          OR (c.kind = ${"catalog"} AND c.status = ${"pending"} AND rl.material_id = materials.id)
                        )
                    ) THEN NULL
                    ELSE ${name}
                  END,
                  category = ${category},
                  supplier_name = ${supplierName},
                  supplier_code = ${supplierCode},
                  unit = ${unit},
                  low_stock_threshold_millis = ${lowStockThresholdMillis},
                  current_unit_cost_micros = ${currentUnitCostMicros},
                  notes = ${notes},
                  updated_at = ${updatedAt},
                  archived_at = COALESCE(archived_at, ${updatedAt})
              WHERE id = ${id}
            `;
          } else if (input.archived === false) {
            updateMaterialStmt = sql`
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
                  archived_at = ${null}
              WHERE id = ${id}
            `;
          }
          const stmts = [updateMaterialStmt];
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
        }).pipe(
          Effect.catchTag(
            "DbQueryError",
            (err): Effect.Effect<never, ValidationError | DbError> =>
              isArchivingMaterial && err.message.includes("NOT NULL constraint")
                ? Effect.fail(
                    new ValidationError({
                      message:
                        "No podés archivar este insumo porque está en un encargo activo. Cancelá o entregá el encargo primero.",
                    })
                  )
                : Effect.fail(err)
          )
        );

        return yield* getMaterialEffect(id);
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
        const activeCommissions = yield* withD1Client(
          getDb,
          (sql) =>
            sql<{ readonly title: string; readonly client_name: string }>`
            SELECT DISTINCT c.title, c.client_name
            FROM commissions c
            LEFT JOIN commission_materials cm ON cm.commission_id = c.id
            LEFT JOIN recipe_lines rl ON rl.design_id = c.design_id
            WHERE c.status IN (${"pending"}, ${"ready"})
              AND (
                cm.material_id = ${id}
                OR (c.kind = ${"catalog"} AND c.status = ${"pending"} AND rl.material_id = ${id})
              )
            ORDER BY c.created_at DESC
            LIMIT 5
          `
        );
        if (activeCommissions.length > 0) {
          const labels = activeCommissions
            .map((c) => `«${c.title}» (${c.client_name})`)
            .join(", ");
          return yield* new ValidationError({
            message: `No podés eliminar este insumo porque está en un encargo activo (${labels}). Cancelá o entregá el encargo primero.`,
          });
        }
        const deletedAt = yield* nowIso;
        yield* withD1Client(getDb, (sql) =>
          sql.batch([
            sql`
              UPDATE materials
              SET archived_at = ${deletedAt},
                  updated_at = ${deletedAt},
                  name = CASE
                    WHEN EXISTS (
                      SELECT 1
                      FROM commissions c
                      LEFT JOIN commission_materials cm ON cm.commission_id = c.id
                      LEFT JOIN recipe_lines rl ON rl.design_id = c.design_id
                      WHERE c.status IN (${"pending"}, ${"ready"})
                        AND (
                          cm.material_id = materials.id
                          OR (c.kind = ${"catalog"} AND c.status = ${"pending"} AND rl.material_id = materials.id)
                        )
                    )
                    OR EXISTS (
                      SELECT 1
                      FROM recipe_lines rl
                      INNER JOIN designs d ON d.id = rl.design_id
                      WHERE rl.material_id = materials.id AND d.archived_at IS NULL
                    ) THEN NULL
                    ELSE name
                  END
              WHERE id = ${id}
            `,
            sql`DELETE FROM material_photos WHERE material_id = ${id}`,
          ])
        ).pipe(
          Effect.catchTag(
            "DbQueryError",
            (err): Effect.Effect<never, ValidationError | DbError> =>
              err.message.includes("NOT NULL constraint")
                ? Effect.fail(
                    new ValidationError({
                      message:
                        "No podés eliminar este insumo porque se usa en un modelo o encargo activo. Actualizá e intentá de nuevo.",
                    })
                  )
                : Effect.fail(err)
          )
        );
        return { deletedId: id, name: existing.name };
      }),

    replaceAndDeleteMaterial: (id, input) =>
      Effect.gen(function* () {
        const replacementId = yield* requireTrimmed(
          input.replacementMaterialId,
          "Insumo de reemplazo",
          100
        );
        if (replacementId === id) {
          return yield* new ValidationError({
            message: "Elegí un insumo distinto para reemplazarlo.",
          });
        }
        const existing = yield* getMaterialEffect(id);
        if (existing.archivedAt !== null) {
          return yield* new NotFoundError({ entity: "Material", id });
        }
        const replacement = yield* getMaterialEffect(replacementId);
        if (replacement.archivedAt !== null) {
          return yield* new ValidationError({
            message:
              "El insumo de reemplazo ya fue eliminado. Elegí otro insumo activo.",
          });
        }

        const quantityByDesign = new Map<string, number>();
        for (const entry of input.designQuantities ?? []) {
          const designId = yield* requireTrimmed(entry.designId, "Modelo", 100);
          if (quantityByDesign.has(designId)) {
            return yield* new ValidationError({
              message: `Cantidad duplicada para el modelo "${designId}".`,
            });
          }
          const qtyPerUnitMillis = yield* requirePositiveInt(
            entry.qtyPerUnitMillis,
            "Cantidad por pieza"
          );
          quantityByDesign.set(designId, qtyPerUnitMillis);
        }

        const activeCommissions = yield* withD1Client(
          getDb,
          (sql) =>
            sql<{ readonly title: string; readonly client_name: string }>`
            SELECT DISTINCT c.title, c.client_name
            FROM commissions c
            LEFT JOIN commission_materials cm ON cm.commission_id = c.id
            LEFT JOIN recipe_lines rl ON rl.design_id = c.design_id
            WHERE c.status IN (${"pending"}, ${"ready"})
              AND (
                cm.material_id = ${id}
                OR (c.kind = ${"catalog"} AND c.status = ${"pending"} AND rl.material_id = ${id})
              )
            ORDER BY c.created_at DESC
            LIMIT 5
          `
        );
        if (activeCommissions.length > 0) {
          const labels = activeCommissions
            .map((c) => `«${c.title}» (${c.client_name})`)
            .join(", ");
          return yield* new ValidationError({
            message: `No podés eliminar este insumo porque está en un encargo activo (${labels}). Cancelá o entregá el encargo primero.`,
          });
        }

        const referencingDesigns = yield* withD1Client(
          getDb,
          (sql) =>
            sql<ReplaceReferencingDesignRow>`
            SELECT rl.design_id,
                   d.name AS design_name,
                   rl.qty_per_unit_millis AS old_qty_per_unit_millis,
                   rl.notes AS old_notes,
                   target.qty_per_unit_millis AS existing_target_qty_per_unit_millis,
                   target.notes AS existing_target_notes
            FROM recipe_lines rl
            INNER JOIN designs d ON d.id = rl.design_id AND d.archived_at IS NULL
            LEFT JOIN recipe_lines target
              ON target.design_id = rl.design_id AND target.material_id = ${replacementId}
            WHERE rl.material_id = ${id}
            ORDER BY d.name ASC
          `
        );

        const sameUnit = existing.unit === replacement.unit;
        if (sameUnit && quantityByDesign.size > 0) {
          return yield* new ValidationError({
            message:
              "Como los dos insumos usan la misma unidad, no hace falta cambiar las cantidades. Actualizá e intentá de nuevo.",
          });
        }
        const swapPlans: Array<{
          readonly designId: string;
          readonly overrideQty: number | undefined;
        }> = [];
        for (const row of referencingDesigns) {
          const overrideQty = sameUnit
            ? undefined
            : quantityByDesign.get(row.design_id);
          if (!sameUnit && overrideQty === undefined) {
            return yield* new ValidationError({
              message: `Como cambia la unidad, indicá la cantidad nueva para «${row.design_name}».`,
            });
          }
          const effectiveQtyMillis = overrideQty ?? row.old_qty_per_unit_millis;
          if (row.existing_target_qty_per_unit_millis !== null) {
            yield* requirePositiveInt(
              row.existing_target_qty_per_unit_millis + effectiveQtyMillis,
              "Cantidad total por pieza"
            );
          }
          if (
            row.existing_target_notes !== null &&
            mergeRecipeLineNotes(row.existing_target_notes, row.old_notes)
              .length > MAX_NOTES_LEN
          ) {
            return yield* new ValidationError({
              message: formatMergedNotesOverflowError(
                MAX_NOTES_LEN,
                row.design_name,
                existing.name
              ),
            });
          }
          swapPlans.push({
            designId: row.design_id,
            overrideQty,
          });
        }

        const replacedAt = yield* nowIso;
        yield* withD1Client(getDb, (sql) => {
          const stmts = [
            sql`
              UPDATE materials
              SET updated_at = ${replacedAt},
                  name = CASE
                    WHEN archived_at IS NOT NULL
                      OR unit != ${existing.unit}
                      OR NOT EXISTS (
                        SELECT 1
                        FROM materials r
                        WHERE r.id = ${replacementId}
                          AND r.archived_at IS NULL
                          AND r.unit = ${replacement.unit}
                      )
                      OR EXISTS (
                        SELECT 1
                        FROM commissions c
                        LEFT JOIN commission_materials cm ON cm.commission_id = c.id
                        LEFT JOIN recipe_lines rl ON rl.design_id = c.design_id
                        WHERE c.status IN (${"pending"}, ${"ready"})
                          AND (
                            cm.material_id = materials.id
                            OR (c.kind = ${"catalog"} AND c.status = ${"pending"} AND rl.material_id = materials.id)
                          )
                      )
                    THEN NULL
                    ELSE name
                  END
              WHERE id = ${id}
            `,
          ];

          for (const plan of swapPlans) {
            if (plan.overrideQty === undefined) {
              stmts.push(
                sql`
                  INSERT INTO recipe_lines (design_id, material_id, qty_per_unit_millis, notes)
                  SELECT rl.design_id,
                         (SELECT id FROM materials WHERE id = ${replacementId} AND archived_at IS NULL),
                         rl.qty_per_unit_millis,
                         rl.notes
                  FROM recipe_lines rl
                  INNER JOIN designs d ON d.id = rl.design_id AND d.archived_at IS NULL
                  WHERE rl.design_id = ${plan.designId} AND rl.material_id = ${id}
                  ON CONFLICT(design_id, material_id) DO UPDATE SET
                    qty_per_unit_millis = recipe_lines.qty_per_unit_millis + excluded.qty_per_unit_millis,
                    notes = CASE
                      WHEN trim(recipe_lines.notes) = '' THEN excluded.notes
                      WHEN trim(excluded.notes) = '' THEN recipe_lines.notes
                      WHEN recipe_lines.notes = excluded.notes THEN recipe_lines.notes
                      WHEN length(recipe_lines.notes || ' · ' || excluded.notes) > ${MAX_NOTES_LEN} THEN NULL
                      ELSE recipe_lines.notes || ' · ' || excluded.notes
                    END
                `
              );
            } else {
              stmts.push(
                sql`
                  INSERT INTO recipe_lines (design_id, material_id, qty_per_unit_millis, notes)
                  SELECT rl.design_id,
                         (SELECT id FROM materials WHERE id = ${replacementId} AND archived_at IS NULL),
                         ${plan.overrideQty},
                         rl.notes
                  FROM recipe_lines rl
                  INNER JOIN designs d ON d.id = rl.design_id AND d.archived_at IS NULL
                  WHERE rl.design_id = ${plan.designId} AND rl.material_id = ${id}
                  ON CONFLICT(design_id, material_id) DO UPDATE SET
                    qty_per_unit_millis = recipe_lines.qty_per_unit_millis + excluded.qty_per_unit_millis,
                    notes = CASE
                      WHEN trim(recipe_lines.notes) = '' THEN excluded.notes
                      WHEN trim(excluded.notes) = '' THEN recipe_lines.notes
                      WHEN recipe_lines.notes = excluded.notes THEN recipe_lines.notes
                      WHEN length(recipe_lines.notes || ' · ' || excluded.notes) > ${MAX_NOTES_LEN} THEN NULL
                      ELSE recipe_lines.notes || ' · ' || excluded.notes
                    END
                `
              );
            }
            stmts.push(
              sql`
                DELETE FROM recipe_lines
                WHERE design_id = ${plan.designId}
                  AND material_id = ${id}
                  AND EXISTS (
                    SELECT 1
                    FROM designs d
                    WHERE d.id = recipe_lines.design_id AND d.archived_at IS NULL
                  )
              `,
              sql`
                UPDATE designs
                SET updated_at = ${replacedAt},
                    name = CASE WHEN archived_at IS NOT NULL THEN NULL ELSE name END
                WHERE id = ${plan.designId}
              `
            );
          }

          stmts.push(
            sql`
              UPDATE materials
              SET archived_at = ${replacedAt},
                  updated_at = ${replacedAt},
                  name = CASE
                    WHEN EXISTS (
                      SELECT 1
                      FROM recipe_lines rl
                      INNER JOIN designs d ON d.id = rl.design_id
                      WHERE rl.material_id = materials.id AND d.archived_at IS NULL
                    ) THEN NULL
                    ELSE name
                  END
              WHERE id = ${id}
            `,
            sql`DELETE FROM material_photos WHERE material_id = ${id}`
          );

          return sql.batch(stmts);
        }).pipe(
          Effect.catchTag(
            "DbQueryError",
            (err): Effect.Effect<never, ValidationError | DbError> => {
              if (!err.message.includes("NOT NULL constraint")) {
                return Effect.fail(err);
              }
              if (err.message.includes("recipe_lines.notes")) {
                return Effect.fail(
                  new ValidationError({
                    message: formatMergedNotesOverflowError(MAX_NOTES_LEN),
                  })
                );
              }
              return Effect.fail(
                new ValidationError({
                  message:
                    "No se pudo reemplazar y eliminar este insumo porque cambió mientras guardabas o está en un encargo activo. Actualizá e intentá de nuevo.",
                })
              );
            }
          )
        );

        return {
          deletedId: id,
          deletedName: existing.name,
          replacementMaterialId: replacement.id,
          replacementMaterialName: replacement.name,
          replacedDesignCount: referencingDesigns.length,
        };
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
          "Cantidad comprada"
        );
        const totalCostMicros = yield* requireSafeMoneyMicros(
          input.totalCostMicros,
          "El costo total de la compra excede el límite permitido."
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notas",
          MAX_NOTES_LEN
        );
        const supplierName =
          input.supplierName === undefined
            ? existing.supplierName
            : yield* requireTrimmed(input.supplierName, "Local", MAX_NAME_LEN);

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
          "Motivo del ajuste",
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
                      message: COPY_ERRORS.adjustmentNegativeStock,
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
      const [activeMaterials, designs, recipeLines, designPhotos] =
        yield* Effect.all(
          [
            loadActiveMaterials,
            loadActiveDesigns,
            loadAllRecipeLines,
            loadAllDesignPhotos,
          ],
          { concurrency: "unbounded" }
        );
      const materials = yield* loadMaterialsForRecipes(
        activeMaterials,
        recipeLines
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
          "Nombre del modelo",
          MAX_NAME_LEN
        );
        const sku = yield* optionalTrimmed(
          input.sku,
          "Código del modelo",
          MAX_CODE_LEN
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notas",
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
            "Precio de venta a local"
          );
        }
        const retailPriceMicros =
          input.retailPriceMicros === null
            ? null
            : yield* requireNonNegativeInt(
                input.retailPriceMicros,
                "Precio de venta directa"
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
            message: `Podés subir hasta ${MAX_DESIGN_PHOTOS} fotos por modelo.`,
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
                VALUES (
                  ${id},
                  (SELECT id FROM materials WHERE id = ${line.materialId} AND archived_at IS NULL),
                  ${line.qtyPerUnitMillis},
                  ${line.notes}
                )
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
        }).pipe(
          Effect.catchTag(
            "DbQueryError",
            (err): Effect.Effect<never, ValidationError | DbError> =>
              err.message.includes("NOT NULL constraint")
                ? Effect.fail(
                    new ValidationError({
                      message:
                        "Uno de los insumos elegidos fue eliminado o archivado. Actualizá e intentá de nuevo.",
                    })
                  )
                : Effect.fail(err)
          )
        );

        return yield* getDesignWithRecipeEffect(id);
      }),

    updateDesign: (id, input) =>
      Effect.gen(function* () {
        const existingWrap = yield* getDesignWithRecipeEffect(id);
        const existing = existingWrap.design;
        const name =
          input.name === undefined
            ? existing.name
            : yield* requireTrimmed(
                input.name,
                "Nombre del modelo",
                MAX_NAME_LEN
              );
        const sku =
          input.sku === undefined
            ? existing.sku
            : yield* optionalTrimmed(
                input.sku,
                "Código del modelo",
                MAX_CODE_LEN
              );
        const notes =
          input.notes === undefined
            ? existing.notes
            : yield* optionalTrimmed(input.notes, "Notas", MAX_NOTES_LEN);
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
            "Precio de venta a local"
          );
        }
        let { retailPriceMicros } = existing;
        if (input.retailPriceMicros === null) {
          retailPriceMicros = null;
        } else if (input.retailPriceMicros !== undefined) {
          retailPriceMicros = yield* requireNonNegativeInt(
            input.retailPriceMicros,
            "Precio de venta directa"
          );
        }
        const updatedAt = yield* nowIso;
        let { archivedAt } = existing;
        if (input.archived === true) {
          if (existing.archivedAt === null) {
            const pendingCommissions = yield* withD1Client(
              getDb,
              (sql) =>
                sql<{ readonly title: string; readonly client_name: string }>`
                SELECT title, client_name
                FROM commissions
                WHERE design_id = ${id} AND status = ${"pending"}
                ORDER BY created_at DESC
                LIMIT 5
              `
            );
            if (pendingCommissions.length > 0) {
              const labels = pendingCommissions
                .map((c) => `«${c.title}» (${c.client_name})`)
                .join(", ");
              return yield* new ValidationError({
                message: `No podés archivar este modelo porque tiene un encargo pendiente (${labels}). Armalo o cancelalo primero.`,
              });
            }
          }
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
                VALUES (
                  ${designId},
                  (SELECT id FROM materials WHERE id = ${line.materialId} AND archived_at IS NULL),
                  ${line.qtyPerUnitMillis},
                  ${line.notes}
                )
              `
            );
          }
          return sql.batch(stmts);
        }).pipe(
          Effect.catchTag(
            "DbQueryError",
            (err): Effect.Effect<never, ValidationError | DbError> =>
              err.message.includes("NOT NULL constraint")
                ? Effect.fail(
                    new ValidationError({
                      message:
                        "Uno de los insumos elegidos fue eliminado o archivado. Actualizá e intentá de nuevo.",
                    })
                  )
                : Effect.fail(err)
          )
        );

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

    getWorkspaceSnapshot: Effect.gen(function* () {
      const serverNowIso = yield* nowIso;
      const salesPageLimit = 50;
      const salesFetchLimit = salesPageLimit + 1;
      const expensesPageLimit = 50;
      const expensesFetchLimit = expensesPageLimit + 1;
      const buildsLimit = 25;

      const batched = yield* withD1Client(getDb, (sql) =>
        sql.batch([
          sql<MaterialRow>`
            SELECT m.id, m.name, m.category, m.supplier_name, m.supplier_code, m.unit,
                   m.stock_qty_millis, m.low_stock_threshold_millis, m.current_unit_cost_micros,
                   m.currency, m.notes, m.created_at, m.updated_at, m.archived_at,
                   mp.id AS photo_id
            FROM materials m
            LEFT JOIN material_photos mp ON mp.material_id = m.id
            WHERE m.archived_at IS NULL
            ORDER BY m.name ASC
            LIMIT ${DEFAULT_LIMIT}
          `,
          sql<DesignRow>`
            SELECT id, name, sku, category, wholesale_price_micros, retail_price_micros,
                   finished_stock_qty, local_stock_qty, notes, created_at, updated_at, archived_at
            FROM designs
            WHERE archived_at IS NULL
            ORDER BY name ASC
            LIMIT ${DEFAULT_LIMIT}
          `,
          sql<RecipeLineRow>`
            SELECT rl.design_id, rl.material_id, rl.qty_per_unit_millis, rl.notes
            FROM recipe_lines rl
            INNER JOIN designs d ON d.id = rl.design_id AND d.archived_at IS NULL
            ORDER BY rl.design_id ASC, rl.material_id ASC
          `,
          sql<MaterialRow>`
            SELECT m.id, m.name, m.category, m.supplier_name, m.supplier_code, m.unit,
                   m.stock_qty_millis, m.low_stock_threshold_millis, m.current_unit_cost_micros,
                   m.currency, m.notes, m.created_at, m.updated_at, m.archived_at,
                   mp.id AS photo_id
            FROM materials m
            LEFT JOIN material_photos mp ON mp.material_id = m.id
            WHERE m.archived_at IS NULL
              AND m.id IN (
                SELECT DISTINCT rl.material_id
                FROM recipe_lines rl
                INNER JOIN designs d ON d.id = rl.design_id AND d.archived_at IS NULL
              )
          `,
          sql<DesignPhotoMetaRow>`
            SELECT id, design_id, mime_type, sort_order, created_at
            FROM design_photos
            ORDER BY design_id ASC, sort_order ASC, created_at ASC
          `,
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
          sql<BuildRow>`
            SELECT id, design_id, design_name, quantity_built, finished_stock_added, total_cost_micros,
                   status, notes, built_at, voided_at
            FROM builds
            ORDER BY built_at DESC, id DESC
            LIMIT ${buildsLimit}
          `,
          sql<BuildSnapshotRow>`
            SELECT bms.build_id, bms.material_id, bms.material_name, bms.unit,
                   bms.qty_deducted_millis, bms.unit_cost_micros
            FROM build_material_snapshots bms
            INNER JOIN (
              SELECT id, built_at
              FROM builds
              ORDER BY built_at DESC, id DESC
              LIMIT ${buildsLimit}
            ) b ON b.id = bms.build_id
            ORDER BY b.built_at DESC, bms.material_name ASC
          `,
          sql<SaleRow>`
            SELECT id, design_id, design_name, quantity_sold, channel,
                   stock_source, commission_id, client_name, is_custom,
                   unit_price_micros, total_revenue_micros, unit_cost_micros, total_cost_micros,
                   status, notes, sold_at, voided_at
            FROM design_sales
            ORDER BY sold_at DESC, id DESC
            LIMIT ${salesFetchLimit}
          `,
          sql<CommissionRow>`
            SELECT id, client_name, kind, design_id, title, quantity,
                   unit_price_micros, total_price_micros, estimated_cost_micros,
                   built_cost_micros, materials_deducted, status, sale_id,
                   notes, created_at, ready_at, delivered_at, cancelled_at
            FROM commissions
            WHERE status IN (${"pending"}, ${"ready"})
            ORDER BY CASE status WHEN 'ready' THEN 0 ELSE 1 END ASC, created_at DESC, id DESC
            LIMIT ${DEFAULT_LIMIT}
          `,
          sql<CommissionMaterialRow>`
            SELECT commission_id, material_id, material_name, unit, qty_millis, unit_cost_micros
            FROM commission_materials
            WHERE commission_id IN (
              SELECT id
              FROM commissions
              WHERE status IN (${"pending"}, ${"ready"})
              ORDER BY CASE status WHEN 'ready' THEN 0 ELSE 1 END ASC, created_at DESC, id DESC
              LIMIT ${DEFAULT_LIMIT}
            )
            ORDER BY commission_id ASC, material_name ASC
          `,
          sql<ShopExpenseRow>`
            SELECT id, title, amount_micros, category, notes, incurred_at, status, voided_at
            FROM shop_expenses
            WHERE status = ${"active"}
            ORDER BY incurred_at DESC, id DESC
            LIMIT ${expensesFetchLimit}
          `,
          sql<SalesMonthlyRollupRow>`
            SELECT substr(datetime(sold_at, '-3 hours'), 1, 7) AS month_key,
                   channel,
                   COUNT(*) AS sale_count,
                   COALESCE(SUM(quantity_sold), 0) AS units_sold,
                   COALESCE(SUM(total_revenue_micros), 0) AS revenue_micros,
                   COALESCE(SUM(total_cost_micros), 0) AS cost_micros
            FROM design_sales
            WHERE status = ${"active"}
            GROUP BY month_key, channel
            ORDER BY month_key DESC, channel ASC
          `,
          sql<DesignSalesTotalRow>`
            SELECT s.design_id,
                   COALESCE(SUM(s.quantity_sold), 0) AS sold_qty,
                   COALESCE(SUM(s.total_revenue_micros), 0) AS sold_revenue_micros,
                   COALESCE(SUM(s.total_cost_micros), 0) AS sold_cost_micros
            FROM design_sales s
            INNER JOIN designs d ON d.id = s.design_id AND d.archived_at IS NULL
            WHERE s.status = ${"active"}
            GROUP BY s.design_id
          `,
          sql<SalesDailyProfitRow>`
            WITH anchor AS (
              SELECT CASE
                WHEN ls IS NOT NULL AND le IS NOT NULL THEN CASE WHEN ls >= le THEN ls ELSE le END
                WHEN ls IS NOT NULL THEN ls
                WHEN le IS NOT NULL THEN le
                ELSE ${serverNowIso}
              END AS anchor_iso
              FROM (
                SELECT
                  (SELECT MAX(sold_at) FROM design_sales WHERE status = ${"active"}) AS ls,
                  (SELECT MAX(incurred_at) FROM shop_expenses WHERE status = ${"active"}) AS le
              )
            ),
            cutoff AS (
              SELECT substr(datetime(anchor_iso, '-1094 days', '-3 hours'), 1, 10) AS cutoff_day_key
              FROM anchor
            )
            SELECT substr(datetime(s.sold_at, '-3 hours'), 1, 10) AS day_key,
                   substr(datetime(s.sold_at, '-3 hours'), 1, 7) AS month_key,
                   COALESCE(SUM(s.quantity_sold), 0) AS sold_qty,
                   COALESCE(SUM(CASE WHEN s.channel = 'direct' THEN s.total_revenue_micros ELSE 0 END), 0) AS direct_revenue_micros,
                   COALESCE(SUM(CASE WHEN s.channel = 'direct' THEN s.total_cost_micros ELSE 0 END), 0) AS direct_cost_micros,
                   COALESCE(SUM(CASE WHEN s.channel = 'wholesale' THEN s.total_revenue_micros ELSE 0 END), 0) AS wholesale_revenue_micros,
                   COALESCE(SUM(CASE WHEN s.channel = 'wholesale' THEN s.total_cost_micros ELSE 0 END), 0) AS wholesale_cost_micros
            FROM design_sales s
            CROSS JOIN cutoff
            WHERE s.status = ${"active"}
              AND substr(datetime(s.sold_at, '-3 hours'), 1, 10) >= cutoff.cutoff_day_key
            GROUP BY day_key, month_key
            ORDER BY day_key DESC
            LIMIT 1096
          `,
          sql<ExpensesMonthlyRollupRow>`
            SELECT substr(datetime(incurred_at, '-3 hours'), 1, 7) AS month_key,
                   COUNT(*) AS expense_count,
                   COALESCE(SUM(amount_micros), 0) AS total_amount_micros
            FROM shop_expenses
            WHERE status = ${"active"}
            GROUP BY month_key
            ORDER BY month_key DESC
          `,
          sql<ExpensesDailyRow>`
            WITH anchor AS (
              SELECT CASE
                WHEN ls IS NOT NULL AND le IS NOT NULL THEN CASE WHEN ls >= le THEN ls ELSE le END
                WHEN ls IS NOT NULL THEN ls
                WHEN le IS NOT NULL THEN le
                ELSE ${serverNowIso}
              END AS anchor_iso
              FROM (
                SELECT
                  (SELECT MAX(sold_at) FROM design_sales WHERE status = ${"active"}) AS ls,
                  (SELECT MAX(incurred_at) FROM shop_expenses WHERE status = ${"active"}) AS le
              )
            ),
            cutoff AS (
              SELECT substr(datetime(anchor_iso, '-1094 days', '-3 hours'), 1, 10) AS cutoff_day_key
              FROM anchor
            )
            SELECT substr(datetime(e.incurred_at, '-3 hours'), 1, 10) AS day_key,
                   substr(datetime(e.incurred_at, '-3 hours'), 1, 7) AS month_key,
                   COALESCE(SUM(e.amount_micros), 0) AS total_amount_micros
            FROM shop_expenses e
            CROSS JOIN cutoff
            WHERE e.status = ${"active"}
              AND substr(datetime(e.incurred_at, '-3 hours'), 1, 10) >= cutoff.cutoff_day_key
            GROUP BY day_key, month_key
            ORDER BY day_key DESC
            LIMIT 1096
          `,
          sql<MaterialPurchasesMonthlyRollupRow>`
            SELECT substr(datetime(recorded_at, '-3 hours'), 1, 7) AS month_key,
                   COUNT(*) AS purchase_count,
                   COALESCE(SUM(total_cost_micros), 0) AS total_cost_micros
            FROM material_price_history
            GROUP BY month_key
            ORDER BY month_key DESC
          `,
        ])
      );

      const [
        materialRows,
        designRows,
        recipeRows,
        recipeMaterialRows,
        photoRows,
        typeRows,
        designCategoryRows,
        supplierRows,
        materialSupplierRows,
        buildRows,
        buildSnapshotRows,
        saleRows,
        commissionRows,
        commissionMaterialRows,
        expenseRows,
        monthlySaleRows,
        designSalesTotalRows,
        dailySaleRows,
        monthlyExpenseRows,
        dailyExpenseRows,
        purchaseRollupRows,
      ] = batched;

      const activeMaterials = materialRows.map(mapMaterialRow);
      const activeDesigns = designRows.map(mapDesignRow);
      const recipeLines = recipeRows.map(mapRecipeLineRow);
      const designPhotos = photoRows.map(mapDesignPhotoMetaRow);
      const seenMaterialIds = new Set(activeMaterials.map((m) => m.id));
      const extraRecipeMaterials: Array<Material> = [];
      for (const row of recipeMaterialRows) {
        if (!seenMaterialIds.has(row.id)) {
          seenMaterialIds.add(row.id);
          extraRecipeMaterials.push(mapMaterialRow(row));
        }
      }
      const materialsForRecipes: ReadonlyArray<Material> =
        extraRecipeMaterials.length === 0
          ? activeMaterials
          : [...activeMaterials, ...extraRecipeMaterials];
      const { designsWithRecipes, forecasts } = buildDesignForecastsAndLists(
        materialsForRecipes,
        activeDesigns,
        recipeLines,
        designPhotos
      );
      const lowStockMaterials = activeMaterials.filter(
        (m) => m.stockQtyMillis <= m.lowStockThresholdMillis
      );
      const salesHasMore = saleRows.length > salesPageLimit;
      const sales = (
        salesHasMore ? saleRows.slice(0, salesPageLimit) : saleRows
      ).map(mapSaleRow);
      const expensesHasMore = expenseRows.length > expensesPageLimit;
      const expenses = (
        expensesHasMore ? expenseRows.slice(0, expensesPageLimit) : expenseRows
      ).map(mapShopExpenseRow);
      const salesAggregates = mapSalesAggregatesResult(
        serverNowIso,
        monthlySaleRows,
        designSalesTotalRows,
        dailySaleRows,
        monthlyExpenseRows,
        dailyExpenseRows,
        purchaseRollupRows
      );

      return {
        serverNowIso: salesAggregates.serverNowIso,
        materials: activeMaterials,
        designs: designsWithRecipes,
        customDesignTypes: mergeCustomDesignTypes(typeRows, designCategoryRows),
        suppliers: mergeSuppliers(supplierRows, materialSupplierRows),
        forecasts,
        lowStockMaterials,
        recentBuilds: mapBuildsWithSnapshots(buildRows, buildSnapshotRows),
        sales,
        salesHasMore,
        salesMonthlyRollups: salesAggregates.monthlyRollups,
        salesDesignTotals: salesAggregates.designTotals,
        salesDailyProfitSeries: salesAggregates.dailyProfitSeries,
        expensesMonthlyRollups: salesAggregates.expensesMonthlyRollups,
        expensesDailySeries: salesAggregates.expensesDailySeries,
        materialPurchasesMonthlyRollups:
          salesAggregates.materialPurchasesMonthlyRollups,
        commissions: mapCommissionsWithMaterials(
          commissionRows,
          commissionMaterialRows
        ),
        expenses,
        expensesHasMore,
      };
    }),

    getForecastSnapshot: Effect.gen(function* () {
      const [
        activeMaterials,
        designs,
        recipeLines,
        designPhotos,
        recentBuilds,
      ] = yield* Effect.all(
        [
          loadActiveMaterials,
          loadActiveDesigns,
          loadAllRecipeLines,
          loadAllDesignPhotos,
          listBuildsEffect(25),
        ],
        { concurrency: "unbounded" }
      );
      const materials = yield* loadMaterialsForRecipes(
        activeMaterials,
        recipeLines
      );
      const { forecasts } = buildDesignForecastsAndLists(
        materials,
        designs,
        recipeLines,
        designPhotos
      );
      const lowStockMaterials = activeMaterials.filter(
        (m) => m.stockQtyMillis <= m.lowStockThresholdMillis
      );

      return { forecasts, lowStockMaterials, recentBuilds };
    }),

    computeBatchPlan: (targets) =>
      Effect.gen(function* () {
        const [activeMaterials, designs, recipeLines, designPhotos] =
          yield* Effect.all(
            [
              loadActiveMaterials,
              loadActiveDesigns,
              loadAllRecipeLines,
              loadAllDesignPhotos,
            ],
            { concurrency: "unbounded" }
          );
        const materials = yield* loadMaterialsForRecipes(
          activeMaterials,
          recipeLines
        );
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
          "Cantidad armada"
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notas del armado",
          MAX_NOTES_LEN
        );
        const designWrap = yield* getDesignWithRecipeEffect(input.designId);
        if (designWrap.design.archivedAt !== null) {
          return yield* new NotFoundError({
            entity: "Design",
            id: input.designId,
          });
        }
        if (designWrap.recipe.length === 0) {
          return yield* new ValidationError({
            message: `El modelo «${designWrap.design.name}» todavía no tiene materiales`,
          });
        }

        const materials = yield* loadMaterialsByIds(
          designWrap.recipe.map((line) => line.materialId)
        );
        const materialsById = new Map<string, Material>();
        for (const m of materials) {
          if (m.archivedAt === null) {
            materialsById.set(m.id, m);
          }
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
              materialName: COPY_FALLBACKS.missingMaterial,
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
                id, design_id, design_name, quantity_built, finished_stock_added, total_cost_micros,
                status, notes, built_at, voided_at
              ) VALUES (
                ${buildId},
                (SELECT id FROM designs WHERE id = ${designWrap.design.id} AND archived_at IS NULL),
                ${designWrap.design.name}, ${quantityBuilt}, ${quantityBuilt},
                ${totalCostMicros}, ${"active"}, ${notes}, ${builtAt}, ${null}
              )
            `,
            sql`
              UPDATE designs
              SET finished_stock_qty = finished_stock_qty + ${quantityBuilt},
                  updated_at = ${builtAt}
              WHERE id = ${designWrap.design.id} AND archived_at IS NULL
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
          Effect.catchTag(
            "DbQueryError",
            (
              err
            ): Effect.Effect<
              never,
              InsufficientStockError | NotFoundError | DbError
            > => {
              if (err.message.includes("NOT NULL constraint")) {
                return Effect.fail(
                  new NotFoundError({
                    entity: "Design",
                    id: designWrap.design.id,
                  })
                );
              }
              if (!(
                err.message.includes("ConstraintError") ||
                err.message.includes("CHECK constraint")
              )) {
                return Effect.fail(err);
              }
              return Effect.gen(function* () {
                const freshMaterials = yield* loadMaterialsByIds(
                  planLines.map((item) => item.material.id)
                );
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
            }
          )
        );

        const createdOpt = yield* getBuildByIdEffect(buildId);
        if (Option.isNone(createdOpt)) {
          return yield* new DbQueryError({
            message: COPY_ERRORS.buildReadBackFailed,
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

        if (build.finishedStockAdded > 0) {
          const designWrap = yield* getDesignWithRecipeEffect(
            build.designId
          ).pipe(Effect.catchTag("NotFoundError", () => Effect.succeed(null)));
          const availableQty = designWrap
            ? designWrap.design.finishedStockQty
            : 0;
          if (availableQty < build.finishedStockAdded) {
            return yield* new InsufficientFinishedStockError({
              message: `No se puede anular este armado de «${build.designName}» porque parte de esas piezas ya se vendieron o salieron del stock (tenés ${availableQty} en taller).`,
              designId: build.designId,
              availableQty,
              requestedQty: build.finishedStockAdded,
            });
          }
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
                       ${snap.unitCostMicros}, ${buildId}, ${`Armado deshecho: ${build.designName}`}, ${voidedAt}
                FROM materials
                WHERE id = ${snap.materialId}
              `
            );
          }
          if (build.finishedStockAdded > 0) {
            stmts.push(
              sql`
                UPDATE designs
                SET finished_stock_qty = finished_stock_qty - ${build.finishedStockAdded},
                    updated_at = ${voidedAt}
                WHERE id = ${build.designId}
              `
            );
          }
          return sql.batch(stmts);
        }).pipe(
          Effect.catchTag(
            "DbQueryError",
            (
              err
            ): Effect.Effect<
              never,
              BuildAlreadyVoidedError | InsufficientFinishedStockError | DbError
            > => {
              if (
                err.message.includes("UniqueViolation") ||
                err.message.includes("UNIQUE constraint")
              ) {
                return Effect.fail(
                  new BuildAlreadyVoidedError({ id: buildId })
                );
              }
              if (
                err.message.includes("ConstraintError") ||
                err.message.includes("CHECK constraint")
              ) {
                return Effect.gen(function* () {
                  const fresh = yield* getDesignWithRecipeEffect(
                    build.designId
                  ).pipe(
                    Effect.catchTag("NotFoundError", () => Effect.succeed(null))
                  );
                  const availableQty = fresh
                    ? fresh.design.finishedStockQty
                    : 0;
                  return yield* new InsufficientFinishedStockError({
                    message: `No se puede anular este armado de «${build.designName}» porque parte de esas piezas ya se vendieron o salieron del stock (tenés ${availableQty} en taller).`,
                    designId: build.designId,
                    availableQty,
                    requestedQty: build.finishedStockAdded,
                  });
                });
              }
              return Effect.fail(err);
            }
          )
        );

        const updatedOpt = yield* getBuildByIdEffect(buildId);
        if (Option.isNone(updatedOpt)) {
          return yield* new NotFoundError({ entity: "Build", id: buildId });
        }
        return updatedOpt.value;
      }),

    listSales: (options = {}) => {
      const capped = Math.max(
        1,
        Math.min(200, Math.floor(options.limit ?? 50))
      );
      const fetchLimit = capped + 1;
      const monthKey = options.monthKey?.trim() ?? "";
      const channel = options.channel ?? null;
      const cursorSoldAt = options.cursorSoldAt?.trim() ?? "";
      const cursorId = options.cursorId?.trim() ?? "";
      const hasCursor = cursorSoldAt.length > 0 && cursorId.length > 0;

      return Effect.gen(function* () {
        const currentIso = monthKey === "__3m__" ? yield* nowIso : "";
        const recentMonths =
          monthKey === "__3m__" ? listRecentMonthKeys(currentIso, 3) : [];
        return yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const conditions = [sql`1 = 1`];
            if (monthKey === "__3m__" && recentMonths.length > 0) {
              const [m0, m1, m2] = recentMonths;
              conditions.push(
                sql`substr(datetime(sold_at, '-3 hours'), 1, 7) IN (${m0 ?? ""}, ${m1 ?? ""}, ${m2 ?? ""})`
              );
            } else if (monthKey.length === 7) {
              conditions.push(
                sql`substr(datetime(sold_at, '-3 hours'), 1, 7) = ${monthKey}`
              );
            }
            if (channel !== null) {
              conditions.push(sql`channel = ${channel}`);
            }
            if (hasCursor) {
              conditions.push(
                sql`(sold_at < ${cursorSoldAt} OR (sold_at = ${cursorSoldAt} AND id < ${cursorId}))`
              );
            }

            const rows = yield* sql<SaleRow>`
              SELECT id, design_id, design_name, quantity_sold, channel,
                     stock_source, commission_id, client_name, is_custom,
                     unit_price_micros, total_revenue_micros, unit_cost_micros, total_cost_micros,
                     status, notes, sold_at, voided_at
              FROM design_sales
              WHERE ${sql.and(conditions)}
              ORDER BY sold_at DESC, id DESC
              LIMIT ${fetchLimit}
            `;
            const hasMore = rows.length > capped;
            const sliced = hasMore ? rows.slice(0, capped) : rows;
            return {
              sales: sliced.map(mapSaleRow),
              hasMore,
            };
          })
        );
      });
    },

    getSalesAggregates: Effect.gen(function* () {
      const serverNowIso = yield* nowIso;
      return yield* withD1Client(getDb, (sql) =>
        Effect.gen(function* () {
          const [
            monthlyRows,
            designRows,
            dailyRows,
            expenseRows,
            expenseDailyRows,
            purchaseRows,
          ] = yield* sql.batch([
            sql<SalesMonthlyRollupRow>`
              SELECT substr(datetime(sold_at, '-3 hours'), 1, 7) AS month_key,
                     channel,
                     COUNT(*) AS sale_count,
                     COALESCE(SUM(quantity_sold), 0) AS units_sold,
                     COALESCE(SUM(total_revenue_micros), 0) AS revenue_micros,
                     COALESCE(SUM(total_cost_micros), 0) AS cost_micros
              FROM design_sales
              WHERE status = ${"active"}
              GROUP BY month_key, channel
              ORDER BY month_key DESC, channel ASC
            `,
            sql<DesignSalesTotalRow>`
              SELECT s.design_id,
                     COALESCE(SUM(s.quantity_sold), 0) AS sold_qty,
                     COALESCE(SUM(s.total_revenue_micros), 0) AS sold_revenue_micros,
                     COALESCE(SUM(s.total_cost_micros), 0) AS sold_cost_micros
              FROM design_sales s
              INNER JOIN designs d ON d.id = s.design_id AND d.archived_at IS NULL
              WHERE s.status = ${"active"}
              GROUP BY s.design_id
            `,
            sql<SalesDailyProfitRow>`
              WITH anchor AS (
                SELECT CASE
                  WHEN ls IS NOT NULL AND le IS NOT NULL THEN CASE WHEN ls >= le THEN ls ELSE le END
                  WHEN ls IS NOT NULL THEN ls
                  WHEN le IS NOT NULL THEN le
                  ELSE ${serverNowIso}
                END AS anchor_iso
                FROM (
                  SELECT
                    (SELECT MAX(sold_at) FROM design_sales WHERE status = ${"active"}) AS ls,
                    (SELECT MAX(incurred_at) FROM shop_expenses WHERE status = ${"active"}) AS le
                )
              ),
              cutoff AS (
                SELECT substr(datetime(anchor_iso, '-1094 days', '-3 hours'), 1, 10) AS cutoff_day_key
                FROM anchor
              )
              SELECT substr(datetime(s.sold_at, '-3 hours'), 1, 10) AS day_key,
                     substr(datetime(s.sold_at, '-3 hours'), 1, 7) AS month_key,
                     COALESCE(SUM(s.quantity_sold), 0) AS sold_qty,
                     COALESCE(SUM(CASE WHEN s.channel = 'direct' THEN s.total_revenue_micros ELSE 0 END), 0) AS direct_revenue_micros,
                     COALESCE(SUM(CASE WHEN s.channel = 'direct' THEN s.total_cost_micros ELSE 0 END), 0) AS direct_cost_micros,
                     COALESCE(SUM(CASE WHEN s.channel = 'wholesale' THEN s.total_revenue_micros ELSE 0 END), 0) AS wholesale_revenue_micros,
                     COALESCE(SUM(CASE WHEN s.channel = 'wholesale' THEN s.total_cost_micros ELSE 0 END), 0) AS wholesale_cost_micros
              FROM design_sales s
              CROSS JOIN cutoff
              WHERE s.status = ${"active"}
                AND substr(datetime(s.sold_at, '-3 hours'), 1, 10) >= cutoff.cutoff_day_key
              GROUP BY day_key, month_key
              ORDER BY day_key DESC
              LIMIT 1096
            `,
            sql<ExpensesMonthlyRollupRow>`
              SELECT substr(datetime(incurred_at, '-3 hours'), 1, 7) AS month_key,
                     COUNT(*) AS expense_count,
                     COALESCE(SUM(amount_micros), 0) AS total_amount_micros
              FROM shop_expenses
              WHERE status = ${"active"}
              GROUP BY month_key
              ORDER BY month_key DESC
            `,
            sql<ExpensesDailyRow>`
              WITH anchor AS (
                SELECT CASE
                  WHEN ls IS NOT NULL AND le IS NOT NULL THEN CASE WHEN ls >= le THEN ls ELSE le END
                  WHEN ls IS NOT NULL THEN ls
                  WHEN le IS NOT NULL THEN le
                  ELSE ${serverNowIso}
                END AS anchor_iso
                FROM (
                  SELECT
                    (SELECT MAX(sold_at) FROM design_sales WHERE status = ${"active"}) AS ls,
                    (SELECT MAX(incurred_at) FROM shop_expenses WHERE status = ${"active"}) AS le
                )
              ),
              cutoff AS (
                SELECT substr(datetime(anchor_iso, '-1094 days', '-3 hours'), 1, 10) AS cutoff_day_key
                FROM anchor
              )
              SELECT substr(datetime(e.incurred_at, '-3 hours'), 1, 10) AS day_key,
                     substr(datetime(e.incurred_at, '-3 hours'), 1, 7) AS month_key,
                     COALESCE(SUM(e.amount_micros), 0) AS total_amount_micros
              FROM shop_expenses e
              CROSS JOIN cutoff
              WHERE e.status = ${"active"}
                AND substr(datetime(e.incurred_at, '-3 hours'), 1, 10) >= cutoff.cutoff_day_key
              GROUP BY day_key, month_key
              ORDER BY day_key DESC
              LIMIT 1096
            `,
            sql<MaterialPurchasesMonthlyRollupRow>`
              SELECT substr(datetime(recorded_at, '-3 hours'), 1, 7) AS month_key,
                     COUNT(*) AS purchase_count,
                     COALESCE(SUM(total_cost_micros), 0) AS total_cost_micros
              FROM material_price_history
              GROUP BY month_key
              ORDER BY month_key DESC
            `,
          ]);
          return mapSalesAggregatesResult(
            serverNowIso,
            monthlyRows,
            designRows,
            dailyRows,
            expenseRows,
            expenseDailyRows,
            purchaseRows
          );
        })
      );
    }),

    recordSale: (input) =>
      Effect.gen(function* () {
        if (
          !Number.isSafeInteger(input.quantitySold) ||
          input.quantitySold <= 0
        ) {
          return yield* new ValidationError({
            message:
              "La cantidad vendida debe ser un número entero mayor a cero",
          });
        }
        const { quantitySold } = input;
        const unitPriceMicros = yield* requireSafeMoneyMicros(
          input.unitPriceMicros,
          "El precio unitario debe estar entre 0 y el límite permitido."
        );
        const checkedTotalRevenue = yield* requireSafeMoneyMicros(
          unitPriceMicros * quantitySold,
          "El monto total de la venta excede el límite permitido."
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notas de venta",
          MAX_NOTES_LEN
        );
        const clientName = yield* optionalTrimmed(
          input.clientName,
          "Clienta",
          MAX_NAME_LEN
        );
        const stockSource: "studio" | "local" = input.stockSource ?? "studio";
        const designWrap = yield* getDesignWithRecipeEffect(input.designId);
        if (designWrap.design.archivedAt !== null) {
          return yield* new NotFoundError({
            entity: "Design",
            id: input.designId,
          });
        }
        const currentAvailable =
          stockSource === "local"
            ? designWrap.design.localStockQty
            : designWrap.design.finishedStockQty;
        if (currentAvailable < quantitySold) {
          const locationLabel =
            stockSource === "local" ? "en el local" : "en taller";
          return yield* new InsufficientFinishedStockError({
            message: `No hay suficiente stock de «${designWrap.design.name}» (tenés ${currentAvailable} ${locationLabel})`,
            designId: designWrap.design.id,
            availableQty: currentAvailable,
            requestedQty: quantitySold,
          });
        }

        const saleId = yield* makeId("sal");
        const soldAt = yield* nowIso;
        const { unitCostMicros } = designWrap;
        const totalCostMicros = yield* requireSafeMoneyMicros(
          unitCostMicros * quantitySold,
          "El costo total de la venta excede el límite permitido."
        );
        const totalRevenueMicros = checkedTotalRevenue;

        yield* withD1Client(getDb, (sql) =>
          sql.batch([
            stockSource === "local"
              ? sql`
                  UPDATE designs
                  SET local_stock_qty = local_stock_qty - ${quantitySold},
                      updated_at = ${soldAt}
                  WHERE id = ${designWrap.design.id} AND archived_at IS NULL
                `
              : sql`
                  UPDATE designs
                  SET finished_stock_qty = finished_stock_qty - ${quantitySold},
                      updated_at = ${soldAt}
                  WHERE id = ${designWrap.design.id} AND archived_at IS NULL
                `,
            sql`
              INSERT INTO design_sales (
                id, design_id, design_name, quantity_sold, channel,
                stock_source, commission_id, client_name, is_custom,
                unit_price_micros, total_revenue_micros, unit_cost_micros, total_cost_micros,
                status, notes, sold_at, voided_at
              ) VALUES (
                ${saleId},
                (SELECT id FROM designs WHERE id = ${designWrap.design.id} AND archived_at IS NULL),
                ${designWrap.design.name},
                ${quantitySold},
                ${input.channel},
                ${stockSource},
                ${null},
                ${clientName},
                ${0},
                ${unitPriceMicros},
                ${totalRevenueMicros},
                ${unitCostMicros},
                ${totalCostMicros},
                ${"active"},
                ${notes},
                ${soldAt},
                ${null}
              )
            `,
          ])
        ).pipe(
          Effect.catchTag(
            "DbQueryError",
            (
              err
            ): Effect.Effect<
              never,
              InsufficientFinishedStockError | NotFoundError | DbError
            > => {
              if (err.message.includes("NOT NULL constraint")) {
                return Effect.fail(
                  new NotFoundError({
                    entity: "Design",
                    id: designWrap.design.id,
                  })
                );
              }
              if (!(
                err.message.includes("ConstraintError") ||
                err.message.includes("CHECK constraint")
              )) {
                return Effect.fail(err);
              }
              return Effect.gen(function* () {
                const fresh = yield* getDesignWithRecipeEffect(
                  designWrap.design.id
                ).pipe(
                  Effect.catchTag("NotFoundError", () => Effect.succeed(null))
                );
                let availableQty = 0;
                if (fresh) {
                  availableQty =
                    stockSource === "local"
                      ? fresh.design.localStockQty
                      : fresh.design.finishedStockQty;
                }
                const locationLabel =
                  stockSource === "local" ? "en el local" : "en taller";
                return yield* new InsufficientFinishedStockError({
                  message: `No hay suficiente stock de «${designWrap.design.name}» (tenés ${availableQty} ${locationLabel})`,
                  designId: designWrap.design.id,
                  availableQty,
                  requestedQty: quantitySold,
                });
              });
            }
          )
        );

        return {
          id: saleId,
          designId: designWrap.design.id,
          designName: designWrap.design.name,
          quantitySold,
          channel: input.channel,
          stockSource,
          commissionId: null,
          clientName,
          isCustom: false,
          unitPriceMicros,
          totalRevenueMicros,
          unitCostMicros,
          totalCostMicros,
          status: "active",
          notes,
          soldAt,
          voidedAt: null,
        };
      }),

    voidSale: (saleId) =>
      Effect.gen(function* () {
        const saleOpt = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<SaleRow>`
              SELECT id, design_id, design_name, quantity_sold, channel,
                     stock_source, commission_id, client_name, is_custom,
                     unit_price_micros, total_revenue_micros, unit_cost_micros, total_cost_micros,
                     status, notes, sold_at, voided_at
              FROM design_sales
              WHERE id = ${saleId}
              LIMIT 1
            `;
            return rows[0] ? Option.some(mapSaleRow(rows[0])) : Option.none();
          })
        );
        if (Option.isNone(saleOpt)) {
          return yield* new NotFoundError({ entity: "Sale", id: saleId });
        }
        const sale = saleOpt.value;
        if (sale.status !== "active") {
          return yield* new SaleAlreadyVoidedError({
            id: saleId,
            message: "La venta ya fue anulada",
          });
        }

        const voidedAt = yield* nowIso;
        const adjId = yield* makeId("fsa");

        yield* withD1Client(getDb, (sql) => {
          if (sale.stockSource === "commission") {
            const stmts = [
              sql`
                UPDATE design_sales
                SET status = ${"voided"}, voided_at = ${voidedAt}
                WHERE id = ${saleId} AND status = ${"active"}
              `,
              sql`
                INSERT INTO finished_stock_adjustments (
                  id, design_id, design_name, kind, delta_qty, balance_after,
                  reference_id, notes, created_at
                ) VALUES (
                  ${adjId},
                  ${sale.designId},
                  ${sale.designName},
                  ${"sale_void"},
                  ${sale.quantitySold},
                  ${0},
                  ${saleId},
                  ${`Venta de encargo anulada: ${sale.designName}`},
                  ${voidedAt}
                )
              `,
            ];
            if (sale.commissionId !== null) {
              stmts.push(
                sql`
                  UPDATE commissions
                  SET status = ${"ready"}, sale_id = ${null}, delivered_at = ${null}
                  WHERE id = ${sale.commissionId} AND sale_id = ${saleId}
                `,
                sql`
                  UPDATE materials
                  SET archived_at = NULL,
                      updated_at = ${voidedAt}
                  WHERE archived_at IS NOT NULL
                    AND id IN (
                      SELECT material_id
                      FROM commission_materials
                      WHERE commission_id = ${sale.commissionId}
                    )
                `
              );
            }
            return sql.batch(stmts);
          }

          if (sale.stockSource === "local") {
            return sql.batch([
              sql`
                UPDATE design_sales
                SET status = ${"voided"}, voided_at = ${voidedAt}
                WHERE id = ${saleId} AND status = ${"active"}
              `,
              sql`
                UPDATE designs
                SET local_stock_qty = local_stock_qty + ${sale.quantitySold},
                    updated_at = ${voidedAt}
                WHERE id = ${sale.designId}
              `,
              sql`
                INSERT INTO finished_stock_adjustments (
                  id, design_id, design_name, kind, delta_qty, balance_after,
                  reference_id, notes, created_at
                )
                SELECT ${adjId}, id, name, ${"sale_void"}, ${sale.quantitySold}, local_stock_qty,
                       ${saleId}, ${`Venta en local anulada de ${sale.designName}`}, ${voidedAt}
                FROM designs
                WHERE id = ${sale.designId}
              `,
            ]);
          }

          return sql.batch([
            sql`
              UPDATE design_sales
              SET status = ${"voided"}, voided_at = ${voidedAt}
              WHERE id = ${saleId} AND status = ${"active"}
            `,
            sql`
              UPDATE designs
              SET finished_stock_qty = finished_stock_qty + ${sale.quantitySold},
                  updated_at = ${voidedAt}
              WHERE id = ${sale.designId}
            `,
            sql`
              INSERT INTO finished_stock_adjustments (
                id, design_id, design_name, kind, delta_qty, balance_after,
                reference_id, notes, created_at
              )
              SELECT ${adjId}, id, name, ${"sale_void"}, ${sale.quantitySold}, finished_stock_qty,
                     ${saleId}, ${`Venta anulada de ${sale.designName}`}, ${voidedAt}
              FROM designs
              WHERE id = ${sale.designId}
            `,
          ]);
        }).pipe(
          Effect.catchTag(
            "DbQueryError",
            (
              err
            ): Effect.Effect<never, SaleAlreadyVoidedError | DbQueryError> =>
              err.message.includes("UniqueViolation") ||
              err.message.includes("UNIQUE constraint")
                ? Effect.fail(
                    new SaleAlreadyVoidedError({
                      id: saleId,
                      message: "La venta ya fue anulada",
                    })
                  )
                : Effect.fail(err)
          )
        );

        return {
          ...sale,
          status: "voided",
          voidedAt,
        };
      }),

    adjustFinishedStock: (designId, input) =>
      Effect.gen(function* () {
        if (!Number.isInteger(input.deltaQty) || input.deltaQty === 0) {
          return yield* new ValidationError({
            message:
              "El ajuste de stock debe ser un número entero distinto de cero",
          });
        }
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notas de ajuste",
          MAX_NOTES_LEN
        );
        const designWrap = yield* getDesignWithRecipeEffect(designId);
        if (designWrap.design.archivedAt !== null) {
          return yield* new NotFoundError({ entity: "Design", id: designId });
        }
        const projected = designWrap.design.finishedStockQty + input.deltaQty;
        if (projected < 0) {
          return yield* new InsufficientFinishedStockError({
            message: `No podés restar ${Math.abs(input.deltaQty)} de «${designWrap.design.name}» (tenés ${designWrap.design.finishedStockQty} en taller)`,
            designId: designWrap.design.id,
            availableQty: designWrap.design.finishedStockQty,
            requestedQty: Math.abs(input.deltaQty),
          });
        }

        const adjId = yield* makeId("fsa");
        const createdAt = yield* nowIso;

        yield* withD1Client(getDb, (sql) =>
          sql.batch([
            sql`
              UPDATE designs
              SET finished_stock_qty = finished_stock_qty + ${input.deltaQty},
                  updated_at = ${createdAt}
              WHERE id = ${designId} AND archived_at IS NULL
            `,
            sql`
              INSERT INTO finished_stock_adjustments (
                id, design_id, design_name, kind, delta_qty, balance_after,
                reference_id, notes, created_at
              ) VALUES (
                ${adjId},
                (SELECT id FROM designs WHERE id = ${designId} AND archived_at IS NULL),
                ${designWrap.design.name},
                ${"manual"},
                ${input.deltaQty},
                COALESCE((SELECT finished_stock_qty FROM designs WHERE id = ${designId} AND archived_at IS NULL), 0),
                ${null},
                ${notes},
                ${createdAt}
              )
            `,
          ])
        ).pipe(
          Effect.catchTag(
            "DbQueryError",
            (
              err
            ): Effect.Effect<
              never,
              InsufficientFinishedStockError | NotFoundError | DbError
            > => {
              if (err.message.includes("NOT NULL constraint")) {
                return Effect.fail(
                  new NotFoundError({ entity: "Design", id: designId })
                );
              }
              if (!(
                err.message.includes("ConstraintError") ||
                err.message.includes("CHECK constraint")
              )) {
                return Effect.fail(err);
              }
              return Effect.gen(function* () {
                const fresh = yield* getDesignWithRecipeEffect(designId).pipe(
                  Effect.catchTag("NotFoundError", () => Effect.succeed(null))
                );
                const availableQty = fresh ? fresh.design.finishedStockQty : 0;
                return yield* new InsufficientFinishedStockError({
                  message: `No podés restar ${Math.abs(input.deltaQty)} de «${designWrap.design.name}» (tenés ${availableQty} en taller)`,
                  designId,
                  availableQty,
                  requestedQty: Math.abs(input.deltaQty),
                });
              });
            }
          )
        );

        const updatedDesign = yield* getDesignWithRecipeEffect(designId);
        const adjustmentRow = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<FinishedStockAdjustmentRow>`
              SELECT id, design_id, design_name, kind, delta_qty, balance_after,
                     reference_id, notes, created_at
              FROM finished_stock_adjustments
              WHERE id = ${adjId}
              LIMIT 1
            `;
            return rows[0]
              ? Option.some(mapFinishedStockAdjustmentRow(rows[0]))
              : Option.none();
          })
        );
        if (Option.isNone(adjustmentRow)) {
          return yield* new DbQueryError({
            message: COPY_ERRORS.adjustmentReadBackFailed,
          });
        }
        return {
          design: updatedDesign,
          adjustment: adjustmentRow.value,
        };
      }),

    transferLocalStock: (input) =>
      Effect.gen(function* () {
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notas de traslado",
          MAX_NOTES_LEN
        );
        if (input.items.length === 0) {
          return yield* new ValidationError({
            message: "Elegí al menos un modelo para mover.",
          });
        }

        const mergedByDesign = new Map<string, number>();
        for (const item of input.items) {
          if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
            return yield* new ValidationError({
              message: "La cantidad a mover debe ser un entero mayor a cero.",
            });
          }
          mergedByDesign.set(
            item.designId,
            (mergedByDesign.get(item.designId) ?? 0) + item.quantity
          );
        }

        const prepared: Array<{
          readonly designWrap: DesignWithRecipe;
          readonly quantity: number;
          readonly transferId: string;
        }> = [];

        for (const [designId, quantity] of mergedByDesign.entries()) {
          const designWrap = yield* getDesignWithRecipeEffect(designId);
          if (designWrap.design.archivedAt !== null) {
            return yield* new NotFoundError({ entity: "Design", id: designId });
          }
          const available =
            input.direction === "to_local"
              ? designWrap.design.finishedStockQty
              : designWrap.design.localStockQty;
          if (available < quantity) {
            const whereLabel =
              input.direction === "to_local" ? "en taller" : "en el local";
            return yield* new InsufficientFinishedStockError({
              message: `No tenés suficientes unidades de «${designWrap.design.name}» (${available} ${whereLabel}).`,
              designId,
              availableQty: available,
              requestedQty: quantity,
            });
          }
          const transferId = yield* makeId("ltr");
          prepared.push({ designWrap, quantity, transferId });
        }

        const createdAt = yield* nowIso;
        const deltaStudio = input.direction === "to_local" ? -1 : 1;
        const deltaLocal = input.direction === "to_local" ? 1 : -1;

        yield* withD1Client(getDb, (sql) =>
          sql.batch(
            prepared.flatMap(({ designWrap, quantity, transferId }) => [
              sql`
                UPDATE designs
                SET finished_stock_qty = finished_stock_qty + ${deltaStudio * quantity},
                    local_stock_qty = local_stock_qty + ${deltaLocal * quantity},
                    updated_at = ${createdAt}
                WHERE id = ${designWrap.design.id} AND archived_at IS NULL
              `,
              sql`
                INSERT INTO local_stock_transfers (
                  id, design_id, design_name, direction, quantity,
                  studio_balance_after, local_balance_after, notes, created_at
                ) VALUES (
                  ${transferId},
                  (SELECT id FROM designs WHERE id = ${designWrap.design.id} AND archived_at IS NULL),
                  ${designWrap.design.name},
                  ${input.direction},
                  ${quantity},
                  COALESCE((SELECT finished_stock_qty FROM designs WHERE id = ${designWrap.design.id} AND archived_at IS NULL), 0),
                  COALESCE((SELECT local_stock_qty FROM designs WHERE id = ${designWrap.design.id} AND archived_at IS NULL), 0),
                  ${notes},
                  ${createdAt}
                )
              `,
            ])
          )
        ).pipe(
          Effect.catchTag(
            "DbQueryError",
            (
              err
            ): Effect.Effect<
              never,
              InsufficientFinishedStockError | NotFoundError | DbError
            > => {
              const [first] = prepared;
              if (err.message.includes("NOT NULL constraint")) {
                return Effect.fail(
                  new NotFoundError({
                    entity: "Design",
                    id: first?.designWrap.design.id ?? "",
                  })
                );
              }
              if (!(
                err.message.includes("ConstraintError") ||
                err.message.includes("CHECK constraint")
              )) {
                return Effect.fail(err);
              }
              return Effect.fail(
                new InsufficientFinishedStockError({
                  message:
                    "El stock cambió mientras movías las piezas. Probá de nuevo.",
                  designId: first?.designWrap.design.id ?? "",
                  availableQty: 0,
                  requestedQty: first?.quantity ?? 1,
                })
              );
            }
          )
        );

        const transferIds = prepared.map((p) => p.transferId);
        const transfers = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const list: Array<LocalStockTransfer> = [];
            for (const tid of transferIds) {
              const rows = yield* sql<LocalStockTransferRow>`
                SELECT id, design_id, design_name, direction, quantity,
                       studio_balance_after, local_balance_after, notes, created_at
                FROM local_stock_transfers
                WHERE id = ${tid}
                LIMIT 1
              `;
              const [row] = rows;
              if (row) {
                list.push({
                  id: row.id,
                  designId: row.design_id,
                  designName: row.design_name,
                  direction:
                    row.direction === "from_local" ? "from_local" : "to_local",
                  quantity: row.quantity,
                  studioBalanceAfter: row.studio_balance_after,
                  localBalanceAfter: row.local_balance_after,
                  notes: row.notes,
                  createdAt: row.created_at,
                });
              }
            }
            return list;
          })
        );

        return { transfers };
      }),

    listCommissions: (options = {}) =>
      withD1Client(getDb, (sql) =>
        Effect.gen(function* () {
          const includeClosed = options.includeClosed ?? false;
          const rows = includeClosed
            ? yield* sql<CommissionRow>`
                SELECT id, client_name, kind, design_id, title, quantity,
                       unit_price_micros, total_price_micros, estimated_cost_micros,
                       built_cost_micros, materials_deducted, status, sale_id,
                       notes, created_at, ready_at, delivered_at, cancelled_at
                FROM commissions
                ORDER BY CASE status
                  WHEN 'ready' THEN 0
                  WHEN 'pending' THEN 1
                  WHEN 'delivered' THEN 2
                  ELSE 3
                END ASC, created_at DESC, id DESC
                LIMIT ${DEFAULT_LIMIT}
              `
            : yield* sql<CommissionRow>`
                SELECT id, client_name, kind, design_id, title, quantity,
                       unit_price_micros, total_price_micros, estimated_cost_micros,
                       built_cost_micros, materials_deducted, status, sale_id,
                       notes, created_at, ready_at, delivered_at, cancelled_at
                FROM commissions
                WHERE status IN (${"pending"}, ${"ready"})
                ORDER BY CASE status WHEN 'ready' THEN 0 ELSE 1 END ASC, created_at DESC, id DESC
                LIMIT ${DEFAULT_LIMIT}
              `;

          if (rows.length === 0) return [];

          const matRows = includeClosed
            ? yield* sql<CommissionMaterialRow>`
                SELECT commission_id, material_id, material_name, unit, qty_millis, unit_cost_micros
                FROM commission_materials
                WHERE commission_id IN (
                  SELECT id
                  FROM commissions
                  ORDER BY CASE status
                    WHEN 'ready' THEN 0
                    WHEN 'pending' THEN 1
                    WHEN 'delivered' THEN 2
                    ELSE 3
                  END ASC, created_at DESC, id DESC
                  LIMIT ${DEFAULT_LIMIT}
                )
                ORDER BY commission_id ASC, material_name ASC
              `
            : yield* sql<CommissionMaterialRow>`
                SELECT commission_id, material_id, material_name, unit, qty_millis, unit_cost_micros
                FROM commission_materials
                WHERE commission_id IN (
                  SELECT id
                  FROM commissions
                  WHERE status IN (${"pending"}, ${"ready"})
                  ORDER BY CASE status WHEN 'ready' THEN 0 ELSE 1 END ASC, created_at DESC, id DESC
                  LIMIT ${DEFAULT_LIMIT}
                )
                ORDER BY commission_id ASC, material_name ASC
              `;
          const matsByCommission = new Map<string, Array<CommissionMaterial>>();
          for (const mr of matRows) {
            const mapped = mapCommissionMaterialRow(mr);
            const list = matsByCommission.get(mapped.commissionId);
            if (list) {
              list.push(mapped);
            } else {
              matsByCommission.set(mapped.commissionId, [mapped]);
            }
          }

          return rows.map((row) =>
            mapCommissionRow(row, matsByCommission.get(row.id) ?? [])
          );
        })
      ),

    createCommission: (input) =>
      Effect.gen(function* () {
        const clientName = yield* requireTrimmed(
          input.clientName,
          "Nombre de clienta",
          MAX_NAME_LEN
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notas del encargo",
          MAX_NOTES_LEN
        );
        const quantity = input.quantity ?? 1;
        if (!Number.isSafeInteger(quantity) || quantity <= 0) {
          return yield* new ValidationError({
            message: "La cantidad del encargo debe ser un entero mayor a cero.",
          });
        }
        yield* requireSafeMoneyMicros(
          input.unitPriceMicros,
          "El precio debe estar entre 0 y el límite permitido."
        );

        const totalPriceMicros = yield* requireSafeMoneyMicros(
          input.unitPriceMicros * quantity,
          "El precio total excede el límite permitido."
        );

        const commissionId = yield* makeId("com");
        const createdAt = yield* nowIso;

        if (input.kind === "catalog") {
          const designId = input.designId?.trim() ?? "";
          if (designId.length === 0) {
            return yield* new ValidationError({
              message: "Elegí un modelo del catálogo para el encargo.",
            });
          }
          const designWrap = yield* getDesignWithRecipeEffect(designId);
          if (designWrap.design.archivedAt !== null) {
            return yield* new NotFoundError({ entity: "Design", id: designId });
          }
          const customTitle = input.title?.trim() ?? "";
          const title =
            customTitle.length > 0 ? customTitle : designWrap.design.name;
          const estimatedCostMicros = yield* requireSafeMoneyMicros(
            designWrap.unitCostMicros * quantity,
            "El costo estimado excede el límite permitido."
          );

          yield* withD1Client(
            getDb,
            (sql) =>
              sql`
              INSERT INTO commissions (
                id, client_name, kind, design_id, title, quantity,
                unit_price_micros, total_price_micros, estimated_cost_micros,
                built_cost_micros, materials_deducted, status, sale_id,
                notes, created_at, ready_at, delivered_at, cancelled_at
              ) VALUES (
                ${commissionId}, ${clientName}, ${"catalog"}, ${designWrap.design.id},
                ${title}, ${quantity}, ${input.unitPriceMicros}, ${totalPriceMicros},
                ${estimatedCostMicros}, ${null}, ${0}, ${"pending"}, ${null},
                ${notes}, ${createdAt}, ${null}, ${null}, ${null}
              )
            `
          );

          return {
            id: commissionId,
            clientName,
            kind: "catalog" as const,
            designId: designWrap.design.id,
            title,
            quantity,
            unitPriceMicros: input.unitPriceMicros,
            totalPriceMicros,
            estimatedCostMicros,
            builtCostMicros: null,
            materialsDeducted: false,
            status: "pending" as const,
            saleId: null,
            notes,
            createdAt,
            readyAt: null,
            deliveredAt: null,
            cancelledAt: null,
            materials: [],
          };
        }

        const title = yield* requireTrimmed(
          input.title ?? "",
          "Descripción de la pieza",
          MAX_NAME_LEN
        );
        const { resolvedMaterials, estimatedCostMicros } =
          yield* resolveCustomCommissionMaterials(
            commissionId,
            input.materials ?? [],
            input.manualCostMicros ?? 0
          );

        yield* withD1Client(getDb, (sql) =>
          sql.batch([
            sql`
              INSERT INTO commissions (
                id, client_name, kind, design_id, title, quantity,
                unit_price_micros, total_price_micros, estimated_cost_micros,
                built_cost_micros, materials_deducted, status, sale_id,
                notes, created_at, ready_at, delivered_at, cancelled_at
              ) VALUES (
                ${commissionId}, ${clientName}, ${"custom"}, ${null},
                ${title}, ${quantity}, ${input.unitPriceMicros}, ${totalPriceMicros},
                ${estimatedCostMicros}, ${null}, ${0}, ${"pending"}, ${null},
                ${notes}, ${createdAt}, ${null}, ${null}, ${null}
              )
            `,
            ...resolvedMaterials.map(
              (m) => sql`
                INSERT INTO commission_materials (
                  commission_id, material_id, material_name, unit, qty_millis, unit_cost_micros
                ) VALUES (
                  ${commissionId},
                  (SELECT id FROM materials WHERE id = ${m.materialId} AND archived_at IS NULL),
                  ${m.materialName},
                  ${m.unit},
                  ${m.qtyMillis},
                  ${m.unitCostMicros}
                )
              `
            ),
          ])
        ).pipe(
          Effect.catchTag(
            "DbQueryError",
            (err): Effect.Effect<never, ValidationError | DbError> =>
              err.message.includes("NOT NULL constraint")
                ? Effect.fail(
                    new ValidationError({
                      message:
                        "Uno de los insumos elegidos fue eliminado o archivado. Actualizá e intentá de nuevo.",
                    })
                  )
                : Effect.fail(err)
          )
        );

        return {
          id: commissionId,
          clientName,
          kind: "custom" as const,
          designId: null,
          title,
          quantity,
          unitPriceMicros: input.unitPriceMicros,
          totalPriceMicros,
          estimatedCostMicros,
          builtCostMicros: null,
          materialsDeducted: false,
          status: "pending" as const,
          saleId: null,
          notes,
          createdAt,
          readyAt: null,
          deliveredAt: null,
          cancelledAt: null,
          materials: resolvedMaterials,
        };
      }),

    buildCommission: (commissionId) =>
      Effect.gen(function* () {
        const commOpt = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<CommissionRow>`
              SELECT id, client_name, kind, design_id, title, quantity,
                     unit_price_micros, total_price_micros, estimated_cost_micros,
                     built_cost_micros, materials_deducted, status, sale_id,
                     notes, created_at, ready_at, delivered_at, cancelled_at
              FROM commissions
              WHERE id = ${commissionId}
              LIMIT 1
            `;
            const [row] = rows;
            if (!row) return Option.none();
            const matRows = yield* sql<CommissionMaterialRow>`
              SELECT commission_id, material_id, material_name, unit, qty_millis, unit_cost_micros
              FROM commission_materials
              WHERE commission_id = ${commissionId}
              ORDER BY material_name ASC
            `;
            return Option.some(
              mapCommissionRow(row, matRows.map(mapCommissionMaterialRow))
            );
          })
        );
        if (Option.isNone(commOpt)) {
          return yield* new NotFoundError({
            entity: "Commission",
            id: commissionId,
          });
        }
        const comm = commOpt.value;
        if (comm.status !== "pending") {
          return yield* new CommissionStateError({
            id: commissionId,
            message: "Este encargo ya no está pendiente de armado.",
          });
        }

        const requiredLines: Array<{
          readonly materialId: string;
          readonly qtyMillis: number;
        }> = [];
        if (comm.kind === "catalog" && comm.designId) {
          const designWrap = yield* getDesignWithRecipeEffect(
            comm.designId
          ).pipe(Effect.catchTag("NotFoundError", () => Effect.succeed(null)));
          if (!designWrap || designWrap.recipe.length === 0) {
            return yield* new CommissionStateError({
              id: commissionId,
              message:
                "Este modelo todavía no tiene materiales cargados. Agregá sus materiales antes de armarlo.",
            });
          }
          for (const line of designWrap.recipe) {
            requiredLines.push({
              materialId: line.materialId,
              qtyMillis: line.qtyPerUnitMillis * comm.quantity,
            });
          }
        } else {
          for (const m of comm.materials) {
            requiredLines.push({
              materialId: m.materialId,
              qtyMillis: m.qtyMillis,
            });
          }
        }

        const readyAt = yield* nowIso;

        if (requiredLines.length === 0) {
          const builtCostMicros = yield* requireSafeMoneyMicros(
            comm.estimatedCostMicros,
            "El costo total de insumos excede el límite permitido."
          );
          yield* withD1Client(
            getDb,
            (sql) =>
              sql`
              UPDATE commissions
              SET status = CASE WHEN status = ${"pending"} THEN ${"ready"} ELSE NULL END,
                  materials_deducted = ${0},
                  built_cost_micros = ${builtCostMicros},
                  ready_at = ${readyAt}
              WHERE id = ${commissionId}
            `
          ).pipe(
            Effect.catchTag(
              "DbQueryError",
              (err): Effect.Effect<never, CommissionStateError | DbError> =>
                err.message.includes("NOT NULL constraint")
                  ? Effect.fail(
                      new CommissionStateError({
                        id: commissionId,
                        message: "Este encargo ya no está pendiente de armado.",
                      })
                    )
                  : Effect.fail(err)
            )
          );
          return {
            ...comm,
            status: "ready" as const,
            materialsDeducted: false,
            builtCostMicros,
            readyAt,
          };
        }

        const resolved: Array<{
          readonly material: Material;
          readonly qtyMillis: number;
          readonly moveId: string;
        }> = [];
        const shortages: Array<ShortageDetail> = [];
        let builtCostMicros = 0;

        for (const reqLine of requiredLines) {
          const mat = yield* getMaterialEffect(reqLine.materialId).pipe(
            Effect.catchTag("NotFoundError", () => Effect.succeed(null))
          );
          if (!mat || mat.archivedAt !== null) {
            shortages.push({
              materialId: reqLine.materialId,
              materialName: mat ? mat.name : "Insumo eliminado",
              unit: mat ? mat.unit : "pcs",
              requiredMillis: reqLine.qtyMillis,
              availableMillis: 0,
              deficitMillis: reqLine.qtyMillis,
            });
            continue;
          }
          if (mat.stockQtyMillis < reqLine.qtyMillis) {
            shortages.push({
              materialId: mat.id,
              materialName: mat.name,
              unit: mat.unit,
              requiredMillis: reqLine.qtyMillis,
              availableMillis: mat.stockQtyMillis,
              deficitMillis: reqLine.qtyMillis - mat.stockQtyMillis,
            });
          }
          builtCostMicros += computeLineCostMicros(
            reqLine.qtyMillis,
            mat.currentUnitCostMicros
          );
          const moveId = yield* makeId("mov");
          resolved.push({
            material: mat,
            qtyMillis: reqLine.qtyMillis,
            moveId,
          });
        }

        if (shortages.length > 0) {
          return yield* new InsufficientStockError({
            message: `Faltan insumos para armar el encargo «${comm.title}».`,
            shortages,
          });
        }

        yield* requireSafeMoneyMicros(
          builtCostMicros,
          "El costo total de insumos excede el límite permitido."
        );

        yield* withD1Client(getDb, (sql) =>
          sql.batch([
            sql`
              UPDATE commissions
              SET status = CASE WHEN status = ${"pending"} THEN ${"ready"} ELSE NULL END,
                  materials_deducted = ${1},
                  built_cost_micros = ${builtCostMicros},
                  ready_at = ${readyAt}
              WHERE id = ${commissionId}
            `,
            sql`
              DELETE FROM commission_materials
              WHERE commission_id = ${commissionId}
            `,
            ...resolved.flatMap(({ material, qtyMillis, moveId }) => [
              sql`
                INSERT INTO commission_materials (
                  commission_id, material_id, material_name, unit, qty_millis, unit_cost_micros
                ) VALUES (
                  ${commissionId},
                  (SELECT id FROM materials WHERE id = ${material.id} AND archived_at IS NULL),
                  ${material.name},
                  ${material.unit},
                  ${qtyMillis},
                  ${material.currentUnitCostMicros}
                )
              `,
              sql`
                UPDATE materials
                SET stock_qty_millis = stock_qty_millis - ${qtyMillis},
                    updated_at = ${readyAt}
                WHERE id = ${material.id} AND archived_at IS NULL
              `,
              sql`
                INSERT INTO stock_movements (
                  id, material_id, kind, delta_qty_millis, balance_after_millis,
                  unit_cost_micros, reference_id, notes, created_at
                )
                SELECT ${moveId}, id, ${"commission_build"}, ${-qtyMillis}, stock_qty_millis,
                       ${material.currentUnitCostMicros}, ${commissionId},
                       ${`Encargo: ${comm.title} (${comm.clientName})`}, ${readyAt}
                FROM materials
                WHERE id = ${material.id} AND archived_at IS NULL
              `,
            ]),
          ])
        ).pipe(
          Effect.catchTag(
            "DbQueryError",
            (
              err
            ): Effect.Effect<
              never,
              CommissionStateError | InsufficientStockError | DbError
            > => {
              if (
                err.message.includes("commissions.status") ||
                err.message.includes("UniqueViolation") ||
                err.message.includes("UNIQUE constraint")
              ) {
                return Effect.fail(
                  new CommissionStateError({
                    id: commissionId,
                    message: "Este encargo ya no está pendiente de armado.",
                  })
                );
              }
              if (
                err.message.includes("NOT NULL constraint") &&
                !err.message.includes("commission_materials.material_id")
              ) {
                return Effect.fail(
                  new CommissionStateError({
                    id: commissionId,
                    message: "Este encargo ya no está pendiente de armado.",
                  })
                );
              }
              if (
                err.message.includes("commission_materials.material_id") ||
                err.message.includes("ConstraintError") ||
                err.message.includes("CHECK constraint")
              ) {
                return Effect.fail(
                  new InsufficientStockError({
                    message: `El stock de insumos cambió al armar «${comm.title}».`,
                    shortages: [],
                  })
                );
              }
              return Effect.fail(err);
            }
          )
        );

        const snapshottedMaterials: Array<CommissionMaterial> = resolved.map(
          ({ material, qtyMillis }) => ({
            commissionId,
            materialId: material.id,
            materialName: material.name,
            unit: material.unit,
            qtyMillis,
            unitCostMicros: material.currentUnitCostMicros,
          })
        );

        return {
          ...comm,
          status: "ready" as const,
          materialsDeducted: true,
          builtCostMicros,
          readyAt,
          materials: snapshottedMaterials,
        };
      }),

    deliverCommission: (commissionId, input = {}) =>
      Effect.gen(function* () {
        const commOpt = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<CommissionRow>`
              SELECT id, client_name, kind, design_id, title, quantity,
                     unit_price_micros, total_price_micros, estimated_cost_micros,
                     built_cost_micros, materials_deducted, status, sale_id,
                     notes, created_at, ready_at, delivered_at, cancelled_at
              FROM commissions
              WHERE id = ${commissionId}
              LIMIT 1
            `;
            const [row] = rows;
            if (!row) return Option.none();
            const matRows = yield* sql<CommissionMaterialRow>`
              SELECT commission_id, material_id, material_name, unit, qty_millis, unit_cost_micros
              FROM commission_materials
              WHERE commission_id = ${commissionId}
              ORDER BY material_name ASC
            `;
            return Option.some(
              mapCommissionRow(row, matRows.map(mapCommissionMaterialRow))
            );
          })
        );
        if (Option.isNone(commOpt)) {
          return yield* new NotFoundError({
            entity: "Commission",
            id: commissionId,
          });
        }
        const comm = commOpt.value;
        if (comm.status !== "ready") {
          return yield* new CommissionStateError({
            id: commissionId,
            message:
              comm.status === "pending"
                ? "Armá el encargo antes de entregarlo."
                : "Este encargo ya fue cerrado.",
          });
        }

        const unitPriceMicros = yield* requireSafeMoneyMicros(
          input.unitPriceMicros ?? comm.unitPriceMicros,
          "El precio final debe estar entre 0 y el límite permitido."
        );
        const notes =
          input.notes === undefined
            ? comm.notes
            : yield* optionalTrimmed(
                input.notes,
                "Notas de entrega",
                MAX_NOTES_LEN
              );

        const totalRevenueMicros = yield* requireSafeMoneyMicros(
          unitPriceMicros * comm.quantity,
          "El monto total excede el límite permitido."
        );

        const saleId = yield* makeId("sal");
        const deliveredAt = yield* nowIso;
        const totalCostMicros = yield* requireSafeMoneyMicros(
          comm.builtCostMicros ?? comm.estimatedCostMicros,
          "El costo total del encargo excede el límite permitido."
        );
        const unitCostMicros = Math.round(totalCostMicros / comm.quantity);
        const isCustomInt = comm.kind === "custom" ? 1 : 0;
        const designIdForSale = comm.designId ?? "";

        yield* withD1Client(getDb, (sql) =>
          sql.batch([
            sql`
              UPDATE commissions
              SET status = CASE WHEN status = ${"ready"} THEN ${"delivered"} ELSE NULL END,
                  unit_price_micros = ${unitPriceMicros},
                  total_price_micros = ${totalRevenueMicros},
                  sale_id = ${saleId},
                  delivered_at = ${deliveredAt},
                  notes = ${notes}
              WHERE id = ${commissionId}
            `,
            sql`
              INSERT INTO design_sales (
                id, design_id, design_name, quantity_sold, channel,
                stock_source, commission_id, client_name, is_custom,
                unit_price_micros, total_revenue_micros, unit_cost_micros, total_cost_micros,
                status, notes, sold_at, voided_at
              ) VALUES (
                ${saleId},
                ${designIdForSale},
                ${comm.title},
                ${comm.quantity},
                ${"direct"},
                ${"commission"},
                ${commissionId},
                ${comm.clientName},
                ${isCustomInt},
                ${unitPriceMicros},
                ${totalRevenueMicros},
                ${unitCostMicros},
                ${totalCostMicros},
                ${"active"},
                ${notes},
                ${deliveredAt},
                ${null}
              )
            `,
          ])
        ).pipe(
          Effect.catchTag(
            "DbQueryError",
            (err): Effect.Effect<never, CommissionStateError | DbError> =>
              err.message.includes("NOT NULL constraint") ||
              err.message.includes("UniqueViolation") ||
              err.message.includes("UNIQUE constraint")
                ? Effect.fail(
                    new CommissionStateError({
                      id: commissionId,
                      message: "Este encargo ya fue entregado o cancelado.",
                    })
                  )
                : Effect.fail(err)
          )
        );

        const updatedCommission: CommissionRecord = {
          ...comm,
          unitPriceMicros,
          totalPriceMicros: totalRevenueMicros,
          status: "delivered",
          saleId,
          deliveredAt,
          notes,
        };
        const sale: SaleRecord = {
          id: saleId,
          designId: designIdForSale,
          designName: comm.title,
          quantitySold: comm.quantity,
          channel: "direct",
          stockSource: "commission",
          commissionId,
          clientName: comm.clientName,
          isCustom: comm.kind === "custom",
          unitPriceMicros,
          totalRevenueMicros,
          unitCostMicros,
          totalCostMicros,
          status: "active",
          notes,
          soldAt: deliveredAt,
          voidedAt: null,
        };
        return { commission: updatedCommission, sale };
      }),

    cancelCommission: (commissionId) =>
      Effect.gen(function* () {
        const commOpt = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<CommissionRow>`
              SELECT id, client_name, kind, design_id, title, quantity,
                     unit_price_micros, total_price_micros, estimated_cost_micros,
                     built_cost_micros, materials_deducted, status, sale_id,
                     notes, created_at, ready_at, delivered_at, cancelled_at
              FROM commissions
              WHERE id = ${commissionId}
              LIMIT 1
            `;
            const [row] = rows;
            if (!row) return Option.none();
            const matRows = yield* sql<CommissionMaterialRow>`
              SELECT commission_id, material_id, material_name, unit, qty_millis, unit_cost_micros
              FROM commission_materials
              WHERE commission_id = ${commissionId}
              ORDER BY material_name ASC
            `;
            return Option.some(
              mapCommissionRow(row, matRows.map(mapCommissionMaterialRow))
            );
          })
        );
        if (Option.isNone(commOpt)) {
          return yield* new NotFoundError({
            entity: "Commission",
            id: commissionId,
          });
        }
        const comm = commOpt.value;
        if (comm.status === "delivered" || comm.status === "cancelled") {
          return yield* new CommissionStateError({
            id: commissionId,
            message: "Este encargo ya no se puede cancelar.",
          });
        }

        const cancelledAt = yield* nowIso;

        if (
          comm.status === "ready" &&
          comm.materialsDeducted &&
          comm.materials.length > 0
        ) {
          const restoreItems: Array<{
            readonly material: CommissionMaterial;
            readonly moveId: string;
          }> = [];
          for (const m of comm.materials) {
            const moveId = yield* makeId("mov");
            restoreItems.push({ material: m, moveId });
          }

          yield* withD1Client(getDb, (sql) =>
            sql.batch([
              sql`
                UPDATE commissions
                SET status = CASE WHEN status = ${"ready"} AND materials_deducted = ${1} THEN ${"cancelled"} ELSE NULL END,
                    cancelled_at = ${cancelledAt}
                WHERE id = ${commissionId}
              `,
              ...restoreItems.flatMap(({ material, moveId }) => [
                sql`
                  UPDATE materials
                  SET stock_qty_millis = stock_qty_millis + ${material.qtyMillis},
                      archived_at = NULL,
                      updated_at = ${cancelledAt}
                  WHERE id = ${material.materialId}
                `,
                sql`
                  INSERT INTO stock_movements (
                    id, material_id, kind, delta_qty_millis, balance_after_millis,
                    unit_cost_micros, reference_id, notes, created_at
                  )
                  SELECT ${moveId}, id, ${"commission_cancel"}, ${material.qtyMillis}, stock_qty_millis,
                         ${material.unitCostMicros}, ${commissionId},
                         ${`Encargo cancelado: ${comm.title}`}, ${cancelledAt}
                  FROM materials
                  WHERE id = ${material.materialId}
                `,
              ]),
            ])
          ).pipe(
            Effect.catchTag(
              "DbQueryError",
              (
                err
              ): Effect.Effect<never, CommissionStateError | DbQueryError> =>
                err.message.includes("NOT NULL constraint") ||
                err.message.includes("UniqueViolation") ||
                err.message.includes("UNIQUE constraint")
                  ? Effect.fail(
                      new CommissionStateError({
                        id: commissionId,
                        message: "Este encargo ya no se puede cancelar.",
                      })
                    )
                  : Effect.fail(err)
            )
          );
        } else {
          yield* withD1Client(
            getDb,
            (sql) =>
              sql`
              UPDATE commissions
              SET status = CASE WHEN status = ${comm.status} AND materials_deducted = ${0} THEN ${"cancelled"} ELSE NULL END,
                  cancelled_at = ${cancelledAt}
              WHERE id = ${commissionId}
            `
          ).pipe(
            Effect.catchTag(
              "DbQueryError",
              (
                err
              ): Effect.Effect<never, CommissionStateError | DbQueryError> =>
                err.message.includes("NOT NULL constraint")
                  ? Effect.fail(
                      new CommissionStateError({
                        id: commissionId,
                        message:
                          "El estado del encargo cambió. Actualizá e intentá de nuevo.",
                      })
                    )
                  : Effect.fail(err)
            )
          );
        }

        return {
          ...comm,
          status: "cancelled" as const,
          cancelledAt,
        };
      }),

    listExpenses: (options = {}) => {
      const requested = options.limit ?? 50;
      const capped = Math.max(
        1,
        Math.min(200, Math.floor(Number.isFinite(requested) ? requested : 50))
      );
      const fetchLimit = capped + 1;
      const monthKey = options.monthKey?.trim() ?? "";
      const cursorIncurredAt = options.cursorIncurredAt?.trim() ?? "";
      const cursorId = options.cursorId?.trim() ?? "";
      const hasCursor = cursorIncurredAt.length > 0 && cursorId.length > 0;

      return Effect.gen(function* () {
        const currentIso = monthKey === "__3m__" ? yield* nowIso : "";
        const recentMonths =
          monthKey === "__3m__" ? listRecentMonthKeys(currentIso, 3) : [];
        return yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const conditions = [sql`status = ${"active"}`];
            if (monthKey === "__3m__" && recentMonths.length > 0) {
              const [m0, m1, m2] = recentMonths;
              conditions.push(
                sql`substr(datetime(incurred_at, '-3 hours'), 1, 7) IN (${m0 ?? ""}, ${m1 ?? ""}, ${m2 ?? ""})`
              );
            } else if (monthKey.length === 7) {
              conditions.push(
                sql`substr(datetime(incurred_at, '-3 hours'), 1, 7) = ${monthKey}`
              );
            }
            if (hasCursor) {
              conditions.push(
                sql`(incurred_at < ${cursorIncurredAt} OR (incurred_at = ${cursorIncurredAt} AND id < ${cursorId}))`
              );
            }
            const rows = yield* sql<ShopExpenseRow>`
              SELECT id, title, amount_micros, category, notes, incurred_at, status, voided_at
              FROM shop_expenses
              WHERE ${sql.and(conditions)}
              ORDER BY incurred_at DESC, id DESC
              LIMIT ${fetchLimit}
            `;
            const hasMore = rows.length > capped;
            const sliced = hasMore ? rows.slice(0, capped) : rows;
            return {
              expenses: sliced.map(mapShopExpenseRow),
              hasMore,
            };
          })
        );
      });
    },

    createExpense: (input) =>
      Effect.gen(function* () {
        const title = yield* requireTrimmed(
          input.title,
          "Descripción del gasto",
          MAX_NAME_LEN
        );
        yield* requireSafeMoneyMicros(
          input.amountMicros,
          "El monto del gasto debe ser mayor a cero y estar dentro del límite permitido.",
          1
        );
        const notes = yield* optionalTrimmed(
          input.notes,
          "Notas del gasto",
          MAX_NOTES_LEN
        );
        const category: ShopExpenseCategory = input.category ?? "packaging";
        const id = yield* makeId("exp");
        const incurredAt = yield* nowIso;

        yield* withD1Client(
          getDb,
          (sql) =>
            sql`
            INSERT INTO shop_expenses (
              id, title, amount_micros, category, notes, incurred_at, status, voided_at
            ) VALUES (
              ${id}, ${title}, ${input.amountMicros}, ${category},
              ${notes}, ${incurredAt}, ${"active"}, ${null}
            )
          `
        );

        return {
          id,
          title,
          amountMicros: input.amountMicros,
          category,
          notes,
          incurredAt,
          status: "active" as const,
          voidedAt: null,
        };
      }),

    voidExpense: (expenseId) =>
      Effect.gen(function* () {
        const expOpt = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            const rows = yield* sql<ShopExpenseRow>`
              SELECT id, title, amount_micros, category, notes, incurred_at, status, voided_at
              FROM shop_expenses
              WHERE id = ${expenseId}
              LIMIT 1
            `;
            return rows[0]
              ? Option.some(mapShopExpenseRow(rows[0]))
              : Option.none();
          })
        );
        if (Option.isNone(expOpt)) {
          return yield* new NotFoundError({ entity: "Expense", id: expenseId });
        }
        const expense = expOpt.value;
        if (expense.status !== "active") {
          return expense;
        }
        const voidedAt = yield* nowIso;

        const persisted = yield* withD1Client(getDb, (sql) =>
          Effect.gen(function* () {
            yield* sql`
              UPDATE shop_expenses
              SET status = ${"voided"}, voided_at = ${voidedAt}
              WHERE id = ${expenseId} AND status = ${"active"}
            `;
            const rows = yield* sql<ShopExpenseRow>`
              SELECT id, title, amount_micros, category, notes, incurred_at, status, voided_at
              FROM shop_expenses
              WHERE id = ${expenseId}
              LIMIT 1
            `;
            return rows[0] ? mapShopExpenseRow(rows[0]) : null;
          })
        );

        return (
          persisted ?? {
            ...expense,
            status: "voided" as const,
            voidedAt,
          }
        );
      }),
  };
};

const SAFE_DB_QUERY_MESSAGES = new Set<string>([
  COPY_ERRORS.buildReadBackFailed,
  COPY_ERRORS.adjustmentReadBackFailed,
]);

const sanitizeDbQueryError = (err: DbQueryError): DbQueryError => {
  if (SAFE_DB_QUERY_MESSAGES.has(err.message)) {
    return err;
  }
  console.error("[warehouse] DbQueryError:", err.message);
  return new DbQueryError({ message: COPY_ERRORS.serverError });
};

const sanitizeDbEffect = <A, E, R>(
  eff: Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> =>
  eff.pipe(
    Effect.mapError((failure) => {
      if (failure instanceof DbQueryError) {
        return sanitizeDbQueryError(failure) as E;
      }
      return failure;
    })
  );

const sanitizeDbService = (service: DbService): DbService => ({
  ping: sanitizeDbEffect(service.ping),
  createSession: (input) => sanitizeDbEffect(service.createSession(input)),
  getSessionByTokenHash: (tokenHash) =>
    sanitizeDbEffect(service.getSessionByTokenHash(tokenHash)),
  touchSession: (tokenHash, lastSeenAt, expiresAt) =>
    sanitizeDbEffect(service.touchSession(tokenHash, lastSeenAt, expiresAt)),
  deleteSession: (tokenHash) =>
    sanitizeDbEffect(service.deleteSession(tokenHash)),
  listMaterials: (filter) => sanitizeDbEffect(service.listMaterials(filter)),
  getMaterial: (id) => sanitizeDbEffect(service.getMaterial(id)),
  createMaterial: (input) => sanitizeDbEffect(service.createMaterial(input)),
  updateMaterial: (id, input) =>
    sanitizeDbEffect(service.updateMaterial(id, input)),
  recordPurchase: (materialId, input) =>
    sanitizeDbEffect(service.recordPurchase(materialId, input)),
  recordAdjustment: (materialId, input) =>
    sanitizeDbEffect(service.recordAdjustment(materialId, input)),
  getMaterialHistory: (materialId) =>
    sanitizeDbEffect(service.getMaterialHistory(materialId)),
  getMaterialPhotoBinary: (photoId) =>
    sanitizeDbEffect(service.getMaterialPhotoBinary(photoId)),
  deleteMaterial: (id) => sanitizeDbEffect(service.deleteMaterial(id)),
  replaceAndDeleteMaterial: (id, input) =>
    sanitizeDbEffect(service.replaceAndDeleteMaterial(id, input)),
  listSuppliers: sanitizeDbEffect(service.listSuppliers),
  addSupplier: (name) => sanitizeDbEffect(service.addSupplier(name)),
  listDesigns: sanitizeDbEffect(service.listDesigns),
  getDesignWithRecipe: (id) =>
    sanitizeDbEffect(service.getDesignWithRecipe(id)),
  createDesign: (input) => sanitizeDbEffect(service.createDesign(input)),
  updateDesign: (id, input) =>
    sanitizeDbEffect(service.updateDesign(id, input)),
  saveRecipe: (designId, lines) =>
    sanitizeDbEffect(service.saveRecipe(designId, lines)),
  getDesignPhotoBinary: (photoId) =>
    sanitizeDbEffect(service.getDesignPhotoBinary(photoId)),
  addDesignPhotos: (designId, photos) =>
    sanitizeDbEffect(service.addDesignPhotos(designId, photos)),
  deleteDesignPhoto: (designId, photoId) =>
    sanitizeDbEffect(service.deleteDesignPhoto(designId, photoId)),
  listDesignTypes: sanitizeDbEffect(service.listDesignTypes),
  addDesignType: (name) => sanitizeDbEffect(service.addDesignType(name)),
  getWorkspaceSnapshot: sanitizeDbEffect(service.getWorkspaceSnapshot),
  getForecastSnapshot: sanitizeDbEffect(service.getForecastSnapshot),
  computeBatchPlan: (targets) =>
    sanitizeDbEffect(service.computeBatchPlan(targets)),
  listBuilds: (limit, cursor) =>
    sanitizeDbEffect(service.listBuilds(limit, cursor)),
  logBuild: (input) => sanitizeDbEffect(service.logBuild(input)),
  voidBuild: (buildId) => sanitizeDbEffect(service.voidBuild(buildId)),
  listSales: (options) => sanitizeDbEffect(service.listSales(options)),
  getSalesAggregates: sanitizeDbEffect(service.getSalesAggregates),
  recordSale: (input) => sanitizeDbEffect(service.recordSale(input)),
  voidSale: (saleId) => sanitizeDbEffect(service.voidSale(saleId)),
  adjustFinishedStock: (designId, input) =>
    sanitizeDbEffect(service.adjustFinishedStock(designId, input)),
  transferLocalStock: (input) =>
    sanitizeDbEffect(service.transferLocalStock(input)),
  listCommissions: (options) =>
    sanitizeDbEffect(service.listCommissions(options)),
  createCommission: (input) =>
    sanitizeDbEffect(service.createCommission(input)),
  buildCommission: (commissionId) =>
    sanitizeDbEffect(service.buildCommission(commissionId)),
  deliverCommission: (commissionId, input) =>
    sanitizeDbEffect(service.deliverCommission(commissionId, input)),
  cancelCommission: (commissionId) =>
    sanitizeDbEffect(service.cancelCommission(commissionId)),
  listExpenses: (options) => sanitizeDbEffect(service.listExpenses(options)),
  createExpense: (input) => sanitizeDbEffect(service.createExpense(input)),
  voidExpense: (expenseId) => sanitizeDbEffect(service.voidExpense(expenseId)),
});

export class Db extends Context.Service<Db, DbService>()("Db") {
  static readonly fromD1 = (db: D1Database): Layer.Layer<Db> =>
    Layer.succeed(
      Db,
      sanitizeDbService(makeD1Service(() => Effect.succeed(db)))
    );

  static readonly cloudflareLayer: Layer.Layer<Db> = Layer.succeed(
    Db,
    sanitizeDbService(
      makeD1Service(() =>
        Effect.gen(function* () {
          const db = yield* Effect.promise(async () => await readDbBinding());
          if (!db) {
            return yield* new DbUnavailableError({
              message: COPY_ERRORS.dbUnavailable,
            });
          }
          return db;
        })
      )
    )
  );
}
