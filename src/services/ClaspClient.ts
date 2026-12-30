import { Command, Query } from "@effect/ui";
import { Context, Effect, Layer, Schema } from "effect";

import {
  COPY_ERRORS,
  formatHttpStatusError,
  formatNotFoundError,
  formatPositiveIntError,
  formatMergedNotesOverflowError,
  normalizeUserErrorMessage,
} from "../copy/esAr.ts";
import {
  ALLOWED_DESIGN_PHOTO_MIME_TYPES,
  BatchPlanResultSchema,
  BuildRecordSchema,
  DesignCategorySchema,
  DesignForecastSchema,
  DesignPhotoUploadSchema,
  DesignSalesTotalSchema,
  DesignWithRecipeSchema,
  MaterialCategorySchema,
  MaterialPriceHistorySchema,
  MaterialSchema,
  MaterialUnitSchema,
  CommissionKindSchema,
  CommissionRecordSchema,
  ExpensesDailyPointSchema,
  ExpensesMonthlyRollupSchema,
  LocalTransferDirectionSchema,
  MaterialPurchasesMonthlyRollupSchema,
  SaleChannelSchema,
  SaleRecordSchema,
  SalesDailyProfitPointSchema,
  SalesMonthlyRollupSchema,
  SessionUserSchema,
  ShopExpenseCategorySchema,
  ShopExpenseSchema,
  StockMovementSchema,
  type BatchPlanResult,
  type BuildRecord,
  type CommissionKind,
  type CommissionRecord,
  type DesignCategory,
  type DesignPhotoUpload,
  type DesignWithRecipe,
  type LocalStockTransfer,
  type LocalTransferDirection,
  type Material,
  type MaterialCategory,
  type MaterialPriceHistory,
  type MaterialUnit,
  type SaleChannel,
  type SaleRecord,
  type ShopExpense,
  type ShopExpenseCategory,
  type StockMovement,
} from "../domain/types.ts";

export class ClaspActionError extends Schema.TaggedError<
  ClaspActionError,
  { readonly brand: unique symbol }
>()("ClaspActionError", {
  message: Schema.String,
}) {}

export const WorkspaceSnapshotSchema = Schema.Struct({
  user: Schema.NullOr(SessionUserSchema),
  serverNowIso: Schema.String,
  materials: Schema.Array(MaterialSchema),
  designs: Schema.Array(DesignWithRecipeSchema),
  customDesignTypes: Schema.Array(Schema.String),
  suppliers: Schema.Array(Schema.String),
  forecasts: Schema.Array(DesignForecastSchema),
  lowStockMaterials: Schema.Array(MaterialSchema),
  recentBuilds: Schema.Array(BuildRecordSchema),
  sales: Schema.Array(SaleRecordSchema),
  salesHasMore: Schema.Boolean,
  salesMonthlyRollups: Schema.Array(SalesMonthlyRollupSchema),
  salesDesignTotals: Schema.Array(DesignSalesTotalSchema),
  salesDailyProfitSeries: Schema.Array(SalesDailyProfitPointSchema),
  expensesMonthlyRollups: Schema.Array(ExpensesMonthlyRollupSchema),
  expensesDailySeries: Schema.Array(ExpensesDailyPointSchema),
  materialPurchasesMonthlyRollups: Schema.Array(
    MaterialPurchasesMonthlyRollupSchema
  ),
  commissions: Schema.Array(CommissionRecordSchema),
  expenses: Schema.Array(ShopExpenseSchema),
  expensesHasMore: Schema.Boolean,
});
export type WorkspaceSnapshot = typeof WorkspaceSnapshotSchema.Type;

export const MaterialHistoryResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    materialId: Schema.String,
    priceHistory: Schema.Array(MaterialPriceHistorySchema),
    movements: Schema.Array(StockMovementSchema),
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type MaterialHistoryCommandResult =
  typeof MaterialHistoryResultSchema.Type;

export const SimpleMutationResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    message: Schema.String,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type SimpleMutationResult = typeof SimpleMutationResultSchema.Type;

export const CreateDesignCommandResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    design: DesignWithRecipeSchema,
    message: Schema.String,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type CreateDesignCommandResult =
  typeof CreateDesignCommandResultSchema.Type;

export const BatchPlanCommandResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    plan: BatchPlanResultSchema,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type BatchPlanCommandResult = typeof BatchPlanCommandResultSchema.Type;

export const PreparedPhotoResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    fileName: Schema.String,
    mimeType: Schema.String,
    imageBase64: Schema.String,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type PreparedPhotoResult = typeof PreparedPhotoResultSchema.Type;

export const DraftDesignPhotoSchema = Schema.Struct({
  id: Schema.String,
  fileName: Schema.String,
  mimeType: Schema.String,
  dataUrl: Schema.String,
});
export type DraftDesignPhoto = typeof DraftDesignPhotoSchema.Type;

export const PreparedPhotoBatchResultSchema = Schema.Struct({
  photos: Schema.Array(DraftDesignPhotoSchema),
  failedCount: Schema.Finite,
});
export type PreparedPhotoBatchResult =
  typeof PreparedPhotoBatchResultSchema.Type;

export const AddDesignTypeCommandResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    name: Schema.String,
    customDesignTypes: Schema.Array(Schema.String),
    message: Schema.String,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type AddDesignTypeCommandResult =
  typeof AddDesignTypeCommandResultSchema.Type;

export const AddSupplierCommandResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    name: Schema.String,
    suppliers: Schema.Array(Schema.String),
    message: Schema.String,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type AddSupplierCommandResult =
  typeof AddSupplierCommandResultSchema.Type;

export interface CreateMaterialPayload {
  readonly name: string;
  readonly category: MaterialCategory;
  readonly supplierName: string;
  readonly supplierCode: string;
  readonly unit: MaterialUnit;
  readonly stockQtyMillis: number;
  readonly lowStockThresholdMillis: number;
  readonly currentUnitCostMicros: number;
  readonly notes: string;
  readonly photo?: DesignPhotoUpload | null | undefined;
  readonly copyPhotoFromMaterialId?: string | null | undefined;
}

export interface UpdateMaterialPayload {
  readonly materialId: string;
  readonly name: string;
  readonly category: MaterialCategory;
  readonly supplierName: string;
  readonly supplierCode: string;
  readonly unit: MaterialUnit;
  readonly lowStockThresholdMillis: number;
  readonly currentUnitCostMicros: number;
  readonly notes: string;
  readonly photo?: DesignPhotoUpload | null | undefined;
}

export interface RecordPurchasePayload {
  readonly materialId: string;
  readonly quantityMillis: number;
  readonly totalCostMicros: number;
  readonly supplierName: string;
  readonly notes: string;
}

export interface ReplaceMaterialDesignQuantityPayload {
  readonly designId: string;
  readonly qtyPerUnitMillis: number;
}

export interface ReplaceAndDeleteMaterialPayload {
  readonly materialId: string;
  readonly replacementMaterialId: string;
  readonly designQuantities?:
    | ReadonlyArray<ReplaceMaterialDesignQuantityPayload>
    | undefined;
}

export interface ReplaceAndDeleteMaterialResult {
  readonly deletedId: string;
  readonly deletedName: string;
  readonly replacementMaterialId: string;
  readonly replacementMaterialName: string;
  readonly replacedDesignCount: number;
}

export interface RecordAdjustmentPayload {
  readonly materialId: string;
  readonly deltaQtyMillis: number;
  readonly notes: string;
}

export interface CreateDesignPayload {
  readonly name: string;
  readonly sku: string;
  readonly category: DesignCategory;
  readonly wholesalePriceMicros: number | null;
  readonly retailPriceMicros: number | null;
  readonly notes: string;
  readonly recipe?:
    | ReadonlyArray<{
        readonly materialId: string;
        readonly qtyPerUnitMillis: number;
        readonly notes: string;
      }>
    | undefined;
  readonly photos?: ReadonlyArray<DesignPhotoUpload> | undefined;
  readonly copyPhotoIds?: ReadonlyArray<string> | undefined;
}

export interface UpdateDesignPayload {
  readonly designId: string;
  readonly name: string;
  readonly sku: string;
  readonly category: DesignCategory;
  readonly wholesalePriceMicros: number | null;
  readonly retailPriceMicros: number | null;
  readonly notes: string;
}

export interface AddDesignPhotosPayload {
  readonly designId: string;
  readonly photos: ReadonlyArray<DesignPhotoUpload>;
}

export interface SaveRecipePayload {
  readonly designId: string;
  readonly lines: ReadonlyArray<{
    readonly materialId: string;
    readonly qtyPerUnitMillis: number;
    readonly notes: string;
  }>;
}

export const SalesPageCommandResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    requestSeq: Schema.Finite,
    sales: Schema.Array(SaleRecordSchema),
    hasMore: Schema.Boolean,
    append: Schema.Boolean,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    requestSeq: Schema.Finite,
    message: Schema.String,
  }),
]);
export type SalesPageCommandResult = typeof SalesPageCommandResultSchema.Type;

export const ExpensesPageCommandResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    requestSeq: Schema.Finite,
    expenses: Schema.Array(ShopExpenseSchema),
    hasMore: Schema.Boolean,
    append: Schema.Boolean,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    requestSeq: Schema.Finite,
    message: Schema.String,
  }),
]);
export type ExpensesPageCommandResult =
  typeof ExpensesPageCommandResultSchema.Type;

export interface ListSalesPayload {
  readonly monthKey: string | null;
  readonly channel: SaleChannel | null;
  readonly limit: number;
  readonly cursorSoldAt: string | null;
  readonly cursorId: string | null;
}

export interface ListExpensesPayload {
  readonly monthKey: string | null;
  readonly limit: number;
  readonly cursorIncurredAt: string | null;
  readonly cursorId: string | null;
}

export interface RecordSalePayload {
  readonly designId: string;
  readonly quantitySold: number;
  readonly channel: SaleChannel;
  readonly stockSource?: "studio" | "local" | undefined;
  readonly clientName?: string | undefined;
  readonly unitPriceMicros: number;
  readonly notes: string;
}

export interface TransferLocalStockPayload {
  readonly direction: LocalTransferDirection;
  readonly items: ReadonlyArray<{
    readonly designId: string;
    readonly quantity: number;
  }>;
  readonly notes: string;
}

export interface CreateCommissionPayload {
  readonly clientName: string;
  readonly kind: CommissionKind;
  readonly designId?: string | null | undefined;
  readonly title?: string | undefined;
  readonly quantity: number;
  readonly unitPriceMicros: number;
  readonly manualCostMicros?: number | undefined;
  readonly materials?:
    | ReadonlyArray<{
        readonly materialId: string;
        readonly qtyMillis: number;
      }>
    | undefined;
  readonly notes: string;
}

export interface DeliverCommissionPayload {
  readonly commissionId: string;
  readonly unitPriceMicros?: number | undefined;
  readonly notes?: string | undefined;
}

export interface CreateExpensePayload {
  readonly title: string;
  readonly amountMicros: number;
  readonly category: ShopExpenseCategory;
  readonly notes: string;
}

export interface AdjustFinishedStockPayload {
  readonly designId: string;
  readonly deltaQty: number;
  readonly notes: string;
}

export interface ClaspClientService {
  readonly loadWorkspace: Effect.Effect<WorkspaceSnapshot, ClaspActionError>;
  readonly loadMaterialHistory: (materialId: string) => Effect.Effect<
    {
      readonly priceHistory: ReadonlyArray<MaterialPriceHistory>;
      readonly movements: ReadonlyArray<StockMovement>;
    },
    ClaspActionError
  >;
  readonly createMaterial: (
    payload: CreateMaterialPayload
  ) => Effect.Effect<Material, ClaspActionError>;
  readonly updateMaterial: (
    payload: UpdateMaterialPayload
  ) => Effect.Effect<Material, ClaspActionError>;
  readonly deleteMaterial: (
    materialId: string
  ) => Effect.Effect<
    { readonly deletedId: string; readonly name: string },
    ClaspActionError
  >;
  readonly replaceAndDeleteMaterial: (
    payload: ReplaceAndDeleteMaterialPayload
  ) => Effect.Effect<ReplaceAndDeleteMaterialResult, ClaspActionError>;
  readonly addSupplier: (name: string) => Effect.Effect<
    {
      readonly name: string;
      readonly suppliers: ReadonlyArray<string>;
    },
    ClaspActionError
  >;
  readonly recordPurchase: (
    payload: RecordPurchasePayload
  ) => Effect.Effect<void, ClaspActionError>;
  readonly recordAdjustment: (
    payload: RecordAdjustmentPayload
  ) => Effect.Effect<void, ClaspActionError>;
  readonly createDesign: (
    payload: CreateDesignPayload
  ) => Effect.Effect<DesignWithRecipe, ClaspActionError>;
  readonly updateDesign: (
    payload: UpdateDesignPayload
  ) => Effect.Effect<DesignWithRecipe, ClaspActionError>;
  readonly addDesignPhotos: (
    payload: AddDesignPhotosPayload
  ) => Effect.Effect<DesignWithRecipe, ClaspActionError>;
  readonly deleteDesignPhoto: (payload: {
    readonly designId: string;
    readonly photoId: string;
  }) => Effect.Effect<DesignWithRecipe, ClaspActionError>;
  readonly addDesignType: (name: string) => Effect.Effect<
    {
      readonly name: string;
      readonly customDesignTypes: ReadonlyArray<string>;
    },
    ClaspActionError
  >;
  readonly saveRecipe: (
    payload: SaveRecipePayload
  ) => Effect.Effect<DesignWithRecipe, ClaspActionError>;
  readonly computeBatchPlan: (
    targets: ReadonlyArray<{
      readonly designId: string;
      readonly desiredQty: number;
    }>
  ) => Effect.Effect<BatchPlanResult, ClaspActionError>;
  readonly olderBuilds: (
    builtAt: string,
    id: string
  ) => Effect.Effect<ReadonlyArray<BuildRecord>, ClaspActionError>;
  readonly logBuild: (payload: {
    readonly designId: string;
    readonly quantityBuilt: number;
    readonly notes: string;
  }) => Effect.Effect<BuildRecord, ClaspActionError>;
  readonly voidBuild: (
    buildId: string
  ) => Effect.Effect<BuildRecord, ClaspActionError>;
  readonly preparePhotoFile: (file: File) => Effect.Effect<
    {
      readonly fileName: string;
      readonly mimeType: string;
      readonly imageBase64: string;
    },
    ClaspActionError
  >;
  readonly preparePhotoFiles: (
    files: ReadonlyArray<File>
  ) => Effect.Effect<PreparedPhotoBatchResult, ClaspActionError>;
  readonly listSales: (payload: ListSalesPayload) => Effect.Effect<
    {
      readonly sales: ReadonlyArray<SaleRecord>;
      readonly hasMore: boolean;
    },
    ClaspActionError
  >;
  readonly listExpenses: (payload: ListExpensesPayload) => Effect.Effect<
    {
      readonly expenses: ReadonlyArray<ShopExpense>;
      readonly hasMore: boolean;
    },
    ClaspActionError
  >;
  readonly recordSale: (
    payload: RecordSalePayload
  ) => Effect.Effect<SaleRecord, ClaspActionError>;
  readonly voidSale: (
    saleId: string
  ) => Effect.Effect<SaleRecord, ClaspActionError>;
  readonly adjustFinishedStock: (
    payload: AdjustFinishedStockPayload
  ) => Effect.Effect<DesignWithRecipe, ClaspActionError>;
  readonly transferLocalStock: (
    payload: TransferLocalStockPayload
  ) => Effect.Effect<
    { readonly transfers: ReadonlyArray<LocalStockTransfer> },
    ClaspActionError
  >;
  readonly createCommission: (
    payload: CreateCommissionPayload
  ) => Effect.Effect<CommissionRecord, ClaspActionError>;
  readonly buildCommission: (
    commissionId: string
  ) => Effect.Effect<CommissionRecord, ClaspActionError>;
  readonly deliverCommission: (
    payload: DeliverCommissionPayload
  ) => Effect.Effect<
    { readonly commission: CommissionRecord; readonly sale: SaleRecord },
    ClaspActionError
  >;
  readonly cancelCommission: (
    commissionId: string
  ) => Effect.Effect<CommissionRecord, ClaspActionError>;
  readonly createExpense: (
    payload: CreateExpensePayload
  ) => Effect.Effect<ShopExpense, ClaspActionError>;
  readonly voidExpense: (
    expenseId: string
  ) => Effect.Effect<ShopExpense, ClaspActionError>;
  readonly signOut: Effect.Effect<void, ClaspActionError>;
}

const fetchJson = async <A>(url: string, init?: RequestInit): Promise<A> => {
  const res = await fetch(url, init);
  if (res.status === 401 && typeof window !== "undefined") {
    window.location.assign("/login");
    throw new Error(COPY_ERRORS.sessionExpired);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      readonly _tag?: string;
      readonly entity?: string;
      readonly message?: string;
      readonly error?: string;
    } | null;
    if (body?._tag === "NotFoundError") {
      throw new Error(formatNotFoundError(body.entity ?? ""));
    }
    if (body?._tag === "BuildAlreadyVoidedError") {
      throw new Error(COPY_ERRORS.buildAlreadyVoided);
    }
    throw new Error(
      normalizeUserErrorMessage(
        body?.message ?? body?.error ?? "",
        formatHttpStatusError(res.status)
      )
    );
  }
  return (await res.json()) as A;
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }
  return btoa(binary);
};

const makeDraftPhotoId = (index: number): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? `draft-${crypto.randomUUID()}`
    : `draft-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`;

const encodeCanvasJpeg = (
  bitmap: ImageBitmap,
  maxDim: number,
  quality: number
): string | null => {
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", quality);
};

const readAndResizeImageFile = async (
  file: File
): Promise<{
  readonly fileName: string;
  readonly mimeType: string;
  readonly imageBase64: string;
}> => {
  const buffer = await file.arrayBuffer();
  const rawMime =
    (file.type || "image/jpeg").split(";")[0]?.trim().toLowerCase() ||
    "image/jpeg";
  const rawDataUrl = `data:${rawMime};base64,${bytesToBase64(new Uint8Array(buffer))}`;
  const isAllowedSmall =
    (ALLOWED_DESIGN_PHOTO_MIME_TYPES as ReadonlyArray<string>).includes(
      rawMime
    ) && file.size < 220_000;

  if (
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function" ||
    isAllowedSmall
  ) {
    return {
      fileName: file.name,
      mimeType: rawMime,
      imageBase64: rawDataUrl,
    };
  }

  try {
    const bitmap = await createImageBitmap(file);
    try {
      let resized = encodeCanvasJpeg(bitmap, 960, 0.8);
      if (resized && resized.length > 500_000) {
        resized = encodeCanvasJpeg(bitmap, 720, 0.7) ?? resized;
      }
      if (!resized) {
        return {
          fileName: file.name,
          mimeType: rawMime,
          imageBase64: rawDataUrl,
        };
      }
      return {
        fileName: file.name,
        mimeType: "image/jpeg",
        imageBase64: resized,
      };
    } finally {
      bitmap.close();
    }
  } catch {
    return {
      fileName: file.name,
      mimeType: rawMime,
      imageBase64: rawDataUrl,
    };
  }
};

export const EMPTY_WORKSPACE: WorkspaceSnapshot = {
  user: null,
  serverNowIso: "",
  materials: [],
  designs: [],
  customDesignTypes: [],
  suppliers: [],
  forecasts: [],
  lowStockMaterials: [],
  recentBuilds: [],
  sales: [],
  salesHasMore: false,
  salesMonthlyRollups: [],
  salesDesignTotals: [],
  salesDailyProfitSeries: [],
  expensesMonthlyRollups: [],
  expensesDailySeries: [],
  materialPurchasesMonthlyRollups: [],
  commissions: [],
  expenses: [],
  expensesHasMore: false,
};

const mergeTestRecipeNotes = (
  existingNotes: string,
  incomingNotes: string
): string => {
  if (existingNotes.trim().length === 0) return incomingNotes;
  if (incomingNotes.trim().length === 0 || existingNotes === incomingNotes) {
    return existingNotes;
  }
  return `${existingNotes} · ${incomingNotes}`;
};

export class ClaspClient extends Context.Service<
  ClaspClient,
  ClaspClientService
>()("ClaspClient") {
  static readonly browserLayer: Layer.Layer<ClaspClient> = Layer.succeed(
    ClaspClient,
    {
      loadWorkspace: Effect.tryPromise({
        try: async () => await fetchJson<WorkspaceSnapshot>("/api/workspace"),
        catch: (cause) =>
          new ClaspActionError({
            message: normalizeUserErrorMessage(
              cause instanceof Error ? cause.message : String(cause)
            ),
          }),
      }),

      loadMaterialHistory: (materialId) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<{
              readonly priceHistory: ReadonlyArray<MaterialPriceHistory>;
              readonly movements: ReadonlyArray<StockMovement>;
            }>(`/api/materials/${encodeURIComponent(materialId)}/history`),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      createMaterial: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<Material>("/api/materials", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      updateMaterial: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<Material>(
              `/api/materials/${encodeURIComponent(payload.materialId)}`,
              {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  name: payload.name,
                  category: payload.category,
                  supplierName: payload.supplierName,
                  supplierCode: payload.supplierCode,
                  unit: payload.unit,
                  lowStockThresholdMillis: payload.lowStockThresholdMillis,
                  currentUnitCostMicros: payload.currentUnitCostMicros,
                  notes: payload.notes,
                  ...(payload.photo === undefined
                    ? {}
                    : { photo: payload.photo }),
                }),
              }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      deleteMaterial: (materialId) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<{
              readonly deletedId: string;
              readonly name: string;
            }>(`/api/materials/${encodeURIComponent(materialId)}`, {
              method: "DELETE",
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      replaceAndDeleteMaterial: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<ReplaceAndDeleteMaterialResult>(
              `/api/materials/${encodeURIComponent(payload.materialId)}/replace-and-delete`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  replacementMaterialId: payload.replacementMaterialId,
                  ...(payload.designQuantities === undefined
                    ? {}
                    : { designQuantities: payload.designQuantities }),
                }),
              }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      addSupplier: (name) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<{
              readonly name: string;
              readonly suppliers: ReadonlyArray<string>;
            }>("/api/suppliers", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ name }),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      recordPurchase: (payload) =>
        Effect.tryPromise({
          try: async () => {
            await fetchJson(
              `/api/materials/${encodeURIComponent(payload.materialId)}/purchases`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  quantityMillis: payload.quantityMillis,
                  totalCostMicros: payload.totalCostMicros,
                  supplierName: payload.supplierName,
                  notes: payload.notes,
                }),
              }
            );
          },
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      recordAdjustment: (payload) =>
        Effect.tryPromise({
          try: async () => {
            await fetchJson(
              `/api/materials/${encodeURIComponent(payload.materialId)}/adjustments`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  deltaQtyMillis: payload.deltaQtyMillis,
                  notes: payload.notes,
                }),
              }
            );
          },
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      createDesign: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<DesignWithRecipe>("/api/designs", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      updateDesign: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<DesignWithRecipe>(
              `/api/designs/${encodeURIComponent(payload.designId)}`,
              {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  name: payload.name,
                  sku: payload.sku,
                  category: payload.category,
                  wholesalePriceMicros: payload.wholesalePriceMicros,
                  retailPriceMicros: payload.retailPriceMicros,
                  notes: payload.notes,
                }),
              }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      addDesignPhotos: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<DesignWithRecipe>(
              `/api/designs/${encodeURIComponent(payload.designId)}/photos`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ photos: payload.photos }),
              }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      deleteDesignPhoto: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<DesignWithRecipe>(
              `/api/designs/${encodeURIComponent(payload.designId)}/photos/${encodeURIComponent(payload.photoId)}`,
              {
                method: "DELETE",
              }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      addDesignType: (name) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<{
              readonly name: string;
              readonly customDesignTypes: ReadonlyArray<string>;
            }>("/api/design-types", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ name }),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      saveRecipe: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<DesignWithRecipe>(
              `/api/designs/${encodeURIComponent(payload.designId)}/recipe`,
              {
                method: "PUT",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ lines: payload.lines }),
              }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      computeBatchPlan: (targets) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<BatchPlanResult>("/api/forecast/plan", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ targets }),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      olderBuilds: (builtAt, id) =>
        Effect.tryPromise({
          try: async () => {
            const page = await fetchJson<{ builds: BuildRecord[] }>(
              `/api/builds?${new URLSearchParams({ cursorBuiltAt: builtAt, cursorId: id })}`
            );
            return page.builds;
          },
          catch: () =>
            new ClaspActionError({
              message: COPY_ERRORS.historyLoadFailed,
            }),
        }),
      logBuild: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<BuildRecord>("/api/builds", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      voidBuild: (buildId) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<BuildRecord>(
              `/api/builds/${encodeURIComponent(buildId)}/void`,
              { method: "POST" }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      preparePhotoFile: (file) =>
        Effect.tryPromise({
          try: async () => await readAndResizeImageFile(file),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      preparePhotoFiles: (files) =>
        Effect.forEach(
          files,
          (file, index) =>
            Effect.tryPromise({
              try: async () => {
                const prepared = await readAndResizeImageFile(file);
                return {
                  id: makeDraftPhotoId(index),
                  fileName: prepared.fileName,
                  mimeType: prepared.mimeType,
                  dataUrl: prepared.imageBase64,
                };
              },
              catch: (cause) =>
                new ClaspActionError({
                  message: normalizeUserErrorMessage(
                    cause instanceof Error ? cause.message : String(cause)
                  ),
                }),
            }).pipe(Effect.option),
          { concurrency: 2 }
        ).pipe(
          Effect.map((outcomes) => {
            const photos: Array<DraftDesignPhoto> = [];
            let failedCount = 0;
            for (const outcome of outcomes) {
              if (outcome._tag === "Some") {
                photos.push(outcome.value);
              } else {
                failedCount += 1;
              }
            }
            return { photos, failedCount };
          })
        ),

      listSales: (payload) =>
        Effect.tryPromise({
          try: async () => {
            const params = new URLSearchParams();
            params.set("limit", String(payload.limit));
            if (payload.monthKey) params.set("month", payload.monthKey);
            if (payload.channel) params.set("channel", payload.channel);
            if (payload.cursorSoldAt)
              params.set("cursorSoldAt", payload.cursorSoldAt);
            if (payload.cursorId) params.set("cursorId", payload.cursorId);
            return await fetchJson<{
              readonly sales: ReadonlyArray<SaleRecord>;
              readonly hasMore: boolean;
            }>(`/api/sales?${params.toString()}`);
          },
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      listExpenses: (payload) =>
        Effect.tryPromise({
          try: async () => {
            const params = new URLSearchParams();
            params.set("limit", String(payload.limit));
            if (payload.monthKey) params.set("month", payload.monthKey);
            if (payload.cursorIncurredAt)
              params.set("cursorIncurredAt", payload.cursorIncurredAt);
            if (payload.cursorId) params.set("cursorId", payload.cursorId);
            return await fetchJson<{
              readonly expenses: ReadonlyArray<ShopExpense>;
              readonly hasMore: boolean;
            }>(`/api/expenses?${params.toString()}`);
          },
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      recordSale: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<SaleRecord>("/api/sales", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      voidSale: (saleId) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<SaleRecord>(
              `/api/sales/${encodeURIComponent(saleId)}/void`,
              { method: "POST" }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      adjustFinishedStock: (payload) =>
        Effect.tryPromise({
          try: async () => {
            const res = await fetchJson<{ readonly design: DesignWithRecipe }>(
              `/api/designs/${encodeURIComponent(payload.designId)}/finished-stock`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  deltaQty: payload.deltaQty,
                  notes: payload.notes,
                }),
              }
            );
            return res.design;
          },
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      transferLocalStock: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<{
              readonly transfers: ReadonlyArray<LocalStockTransfer>;
            }>("/api/local-transfers", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      createCommission: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<CommissionRecord>("/api/commissions", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      buildCommission: (commissionId) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<CommissionRecord>(
              `/api/commissions/${encodeURIComponent(commissionId)}/build`,
              { method: "POST" }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      deliverCommission: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<{
              readonly commission: CommissionRecord;
              readonly sale: SaleRecord;
            }>(
              `/api/commissions/${encodeURIComponent(payload.commissionId)}/deliver`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  unitPriceMicros: payload.unitPriceMicros,
                  notes: payload.notes,
                }),
              }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      cancelCommission: (commissionId) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<CommissionRecord>(
              `/api/commissions/${encodeURIComponent(commissionId)}/cancel`,
              { method: "POST" }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      createExpense: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<ShopExpense>("/api/expenses", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      voidExpense: (expenseId) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<ShopExpense>(
              `/api/expenses/${encodeURIComponent(expenseId)}/void`,
              { method: "POST" }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: normalizeUserErrorMessage(
                cause instanceof Error ? cause.message : String(cause)
              ),
            }),
        }),

      signOut: Effect.tryPromise({
        try: async () => {
          await fetch("/auth/logout", {
            method: "POST",
            headers: { accept: "application/json" },
          });
          if (typeof window !== "undefined") {
            window.location.assign("/login");
          }
        },
        catch: (cause) =>
          new ClaspActionError({
            message: normalizeUserErrorMessage(
              cause instanceof Error ? cause.message : String(cause)
            ),
          }),
      }),
    }
  );

  static readonly testLayer = (
    initial: Partial<WorkspaceSnapshot> = {}
  ): Layer.Layer<ClaspClient> => {
    const snapshot: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      user: {
        email: "maker@example.com",
        displayName: "Shop Maker",
        expiresAt: "2027-12-12T00:00:00.000Z",
      },
      ...initial,
    };
    let materials: Array<Material> = [...snapshot.materials];
    let designs: Array<DesignWithRecipe> = [...snapshot.designs];
    let forecasts = [...snapshot.forecasts];
    let createdDesignCount = 0;
    const materialsById = new Map(materials.map((m) => [m.id, m]));
    const computeTestDesignStats = (
      recipe: ReadonlyArray<{
        readonly materialId: string;
        readonly qtyPerUnitMillis: number;
      }>
    ) => {
      let unitCostMicros = 0;
      let canBuild = recipe.length === 0 ? 0 : Number.POSITIVE_INFINITY;
      for (const line of recipe) {
        const mat = materialsById.get(line.materialId);
        if (!mat) {
          canBuild = 0;
          continue;
        }
        unitCostMicros += Math.round(
          (line.qtyPerUnitMillis * mat.currentUnitCostMicros) / 1000
        );
        const lineCapacity =
          line.qtyPerUnitMillis > 0
            ? Math.floor(mat.stockQtyMillis / line.qtyPerUnitMillis)
            : 0;
        canBuild = Math.min(canBuild, lineCapacity);
      }
      return {
        unitCostMicros,
        canBuild: Number.isFinite(canBuild) ? canBuild : 0,
      };
    };

    return Layer.succeed(ClaspClient, {
      loadWorkspace: Effect.sync(() => ({
        ...snapshot,
        materials: [...materials],
        designs: [...designs],
        forecasts: [...forecasts],
      })),
      loadMaterialHistory: () =>
        Effect.succeed({ priceHistory: [], movements: [] }),
      createMaterial: (payload) =>
        Effect.succeed({
          id: "mat-test-new",
          name: payload.name,
          category: payload.category,
          supplierName: payload.supplierName,
          supplierCode: payload.supplierCode,
          unit: payload.unit,
          stockQtyMillis: payload.stockQtyMillis,
          lowStockThresholdMillis: payload.lowStockThresholdMillis,
          currentUnitCostMicros: payload.currentUnitCostMicros,
          currency: "ARS",
          notes: payload.notes,
          photoUrl:
            payload.photo || payload.copyPhotoFromMaterialId
              ? "/api/material-photos/mph-test-new"
              : null,
          createdAt: "2026-12-13T00:00:00.000Z",
          updatedAt: "2026-12-13T00:00:00.000Z",
          archivedAt: null,
        }),
      updateMaterial: (payload) =>
        Effect.succeed({
          id: payload.materialId,
          name: payload.name,
          category: payload.category,
          supplierName: payload.supplierName,
          supplierCode: payload.supplierCode,
          unit: payload.unit,
          stockQtyMillis: 0,
          lowStockThresholdMillis: payload.lowStockThresholdMillis,
          currentUnitCostMicros: payload.currentUnitCostMicros,
          currency: "ARS",
          notes: payload.notes,
          photoUrl: payload.photo
            ? "/api/material-photos/mph-test-updated"
            : null,
          createdAt: "2026-12-13T00:00:00.000Z",
          updatedAt: "2026-12-13T00:00:00.000Z",
          archivedAt: null,
        }),
      deleteMaterial: (materialId) =>
        Effect.sync(() => {
          const existing = materialsById.get(materialId);
          materials = materials.filter((m) => m.id !== materialId);
          materialsById.delete(materialId);
          return {
            deletedId: materialId,
            name: existing?.name ?? "Insumo eliminado",
          };
        }),
      replaceAndDeleteMaterial: (payload) =>
        Effect.gen(function* () {
          if (payload.materialId === payload.replacementMaterialId) {
            return yield* new ClaspActionError({
              message: "Elegí un insumo distinto para reemplazarlo.",
            });
          }
          const source = materialsById.get(payload.materialId);
          if (!source) {
            return yield* new ClaspActionError({
              message: formatNotFoundError("Material"),
            });
          }
          const replacement = materialsById.get(payload.replacementMaterialId);
          if (!replacement) {
            return yield* new ClaspActionError({
              message:
                "El insumo de reemplazo ya fue eliminado. Elegí otro insumo activo.",
            });
          }
          const qtyByDesign = new Map(
            (payload.designQuantities ?? []).map((entry) => [
              entry.designId,
              entry.qtyPerUnitMillis,
            ])
          );
          const sameUnit = source.unit === replacement.unit;
          if (sameUnit && qtyByDesign.size > 0) {
            return yield* new ClaspActionError({
              message:
                "Como los dos insumos usan la misma unidad, no hace falta cambiar las cantidades. Actualizá e intentá de nuevo.",
            });
          }
          let replacedDesignCount = 0;
          const nextDesigns: Array<DesignWithRecipe> = [];
          const updatedStatsByDesign = new Map<
            string,
            { readonly unitCostMicros: number; readonly canBuild: number }
          >();
          for (const entry of designs) {
            const oldLine = entry.recipe.find(
              (line) => line.materialId === source.id
            );
            if (!oldLine) {
              nextDesigns.push(entry);
              continue;
            }
            const overrideQty = qtyByDesign.get(entry.design.id);
            if (!sameUnit && overrideQty === undefined) {
              return yield* new ClaspActionError({
                message: `Como cambia la unidad, indicá la cantidad nueva para «${entry.design.name}».`,
              });
            }
            const effectiveQty = overrideQty ?? oldLine.qtyPerUnitMillis;
            if (!Number.isSafeInteger(effectiveQty) || effectiveQty <= 0) {
              return yield* new ClaspActionError({
                message: formatPositiveIntError("Cantidad por pieza"),
              });
            }
            const existingTarget = entry.recipe.find(
              (line) => line.materialId === replacement.id
            );
            const mergedNotes = mergeTestRecipeNotes(
              existingTarget?.notes ?? "",
              oldLine.notes
            );
            if (existingTarget && mergedNotes.length > 500) {
              return yield* new ClaspActionError({
                message: formatMergedNotesOverflowError(
                  500,
                  entry.design.name,
                  source.name
                ),
              });
            }
            const nextRecipe = existingTarget
              ? entry.recipe
                  .filter((line) => line.materialId !== source.id)
                  .map((line) =>
                    line.materialId === replacement.id
                      ? {
                          ...line,
                          qtyPerUnitMillis:
                            line.qtyPerUnitMillis + effectiveQty,
                          notes: mergedNotes,
                        }
                      : line
                  )
              : entry.recipe.map((line) =>
                  line.materialId === source.id
                    ? {
                        ...line,
                        materialId: replacement.id,
                        qtyPerUnitMillis: effectiveQty,
                      }
                    : line
                );
            const stats = computeTestDesignStats(nextRecipe);
            replacedDesignCount += 1;
            updatedStatsByDesign.set(entry.design.id, stats);
            nextDesigns.push({
              ...entry,
              recipe: nextRecipe,
              unitCostMicros: stats.unitCostMicros,
              canBuild: stats.canBuild,
            });
          }
          designs = nextDesigns;
          forecasts = forecasts.map((f) => {
            const stats = updatedStatsByDesign.get(f.designId);
            if (!stats) return f;
            return {
              ...f,
              unitCostMicros: stats.unitCostMicros,
              canBuild: stats.canBuild,
              bottleneckMaterialNames: f.bottleneckMaterialNames.map((n) =>
                n === source.name ? replacement.name : n
              ),
            };
          });
          materials = materials.filter((m) => m.id !== source.id);
          materialsById.delete(source.id);
          return {
            deletedId: source.id,
            deletedName: source.name,
            replacementMaterialId: replacement.id,
            replacementMaterialName: replacement.name,
            replacedDesignCount,
          };
        }),
      addSupplier: (name) =>
        Effect.succeed({
          name: name.trim(),
          suppliers: [...new Set([...snapshot.suppliers, name.trim()])],
        }),
      recordPurchase: () => Effect.void,
      recordAdjustment: () => Effect.void,
      createDesign: (payload) =>
        Effect.sync(() => {
          createdDesignCount += 1;
          const id =
            createdDesignCount === 1
              ? "des-test-new"
              : `des-test-new-${createdDesignCount}`;
          const recipe = (payload.recipe ?? []).map((l) => ({
            designId: id,
            materialId: l.materialId,
            qtyPerUnitMillis: l.qtyPerUnitMillis,
            notes: l.notes,
          }));
          const stats = computeTestDesignStats(recipe);
          const created: DesignWithRecipe = {
            design: {
              id,
              name: payload.name,
              sku: payload.sku,
              category: payload.category,
              wholesalePriceMicros: payload.wholesalePriceMicros,
              retailPriceMicros: payload.retailPriceMicros,
              finishedStockQty: 0,
              localStockQty: 0,
              notes: payload.notes,
              createdAt: "2026-12-13T00:00:00.000Z",
              updatedAt: "2026-12-13T00:00:00.000Z",
              archivedAt: null,
            },
            recipe,
            photos: [
              ...(payload.copyPhotoIds ?? []).map((pid, idx) => ({
                id: `dph-copy-${idx}-${pid}`,
                designId: id,
                mimeType: "image/jpeg",
                sortOrder: idx,
                url: `/api/design-photos/dph-copy-${idx}-${pid}`,
                createdAt: "2026-12-13T00:00:00.000Z",
              })),
              ...(payload.photos ?? []).map((p, idx) => {
                const order = (payload.copyPhotoIds?.length ?? 0) + idx;
                return {
                  id: `dph-test-${order}`,
                  designId: id,
                  mimeType: p.mimeType,
                  sortOrder: order,
                  url: `/api/design-photos/dph-test-${order}`,
                  createdAt: "2026-12-13T00:00:00.000Z",
                };
              }),
            ],
            unitCostMicros: stats.unitCostMicros,
            canBuild: stats.canBuild,
          };
          designs = [created, ...designs];
          return created;
        }),
      updateDesign: (payload) =>
        Effect.succeed({
          design: {
            id: payload.designId,
            name: payload.name,
            sku: payload.sku,
            category: payload.category,
            wholesalePriceMicros: payload.wholesalePriceMicros,
            retailPriceMicros: payload.retailPriceMicros,
            finishedStockQty: 0,
            localStockQty: 0,
            notes: payload.notes,
            createdAt: "2026-12-13T00:00:00.000Z",
            updatedAt: "2026-12-13T00:00:00.000Z",
            archivedAt: null,
          },
          recipe: [],
          photos: [],
          unitCostMicros: 0,
          canBuild: 0,
        }),
      addDesignPhotos: (payload) =>
        Effect.succeed({
          design: {
            id: payload.designId,
            name: "Updated Design",
            sku: "",
            category: "necklace",
            wholesalePriceMicros: null,
            retailPriceMicros: null,
            finishedStockQty: 0,
            localStockQty: 0,
            notes: "",
            createdAt: "2026-12-13T00:00:00.000Z",
            updatedAt: "2026-12-13T00:00:00.000Z",
            archivedAt: null,
          },
          recipe: [],
          photos: payload.photos.map((p, idx) => ({
            id: `dph-added-${idx}`,
            designId: payload.designId,
            mimeType: p.mimeType,
            sortOrder: idx,
            url: `/api/design-photos/dph-added-${idx}`,
            createdAt: "2026-12-13T00:00:00.000Z",
          })),
          unitCostMicros: 0,
          canBuild: 0,
        }),
      deleteDesignPhoto: (payload) =>
        Effect.succeed({
          design: {
            id: payload.designId,
            name: "Updated Design",
            sku: "",
            category: "necklace",
            wholesalePriceMicros: null,
            retailPriceMicros: null,
            finishedStockQty: 0,
            localStockQty: 0,
            notes: "",
            createdAt: "2026-12-13T00:00:00.000Z",
            updatedAt: "2026-12-13T00:00:00.000Z",
            archivedAt: null,
          },
          recipe: [],
          photos: [],
          unitCostMicros: 0,
          canBuild: 0,
        }),
      addDesignType: (name) =>
        Effect.succeed({
          name: name.trim(),
          customDesignTypes: [
            ...new Set([...snapshot.customDesignTypes, name.trim()]),
          ],
        }),
      saveRecipe: (payload) =>
        Effect.sync(() => {
          const existing = designs.find(
            (d) => d.design.id === payload.designId
          );
          const recipe = payload.lines.map((l) => ({
            designId: payload.designId,
            materialId: l.materialId,
            qtyPerUnitMillis: l.qtyPerUnitMillis,
            notes: l.notes,
          }));
          const stats = computeTestDesignStats(recipe);
          const updated: DesignWithRecipe = {
            design: existing?.design ?? {
              id: payload.designId,
              name: "Updated Design",
              sku: "",
              category: "necklace",
              wholesalePriceMicros: null,
              retailPriceMicros: null,
              finishedStockQty: 0,
              localStockQty: 0,
              notes: "",
              createdAt: "2026-12-13T00:00:00.000Z",
              updatedAt: "2026-12-13T00:00:00.000Z",
              archivedAt: null,
            },
            recipe,
            photos: existing?.photos ?? [],
            unitCostMicros: stats.unitCostMicros,
            canBuild: stats.canBuild,
          };
          designs = designs.map((d) =>
            d.design.id === payload.designId ? updated : d
          );
          return updated;
        }),
      computeBatchPlan: () =>
        Effect.succeed({
          canFulfillAll: true,
          totalBuildCostMicros: 0,
          totalEstimatedRestockCostMicros: 0,
          shortfalls: [],
        }),
      olderBuilds: () => Effect.succeed([]),
      logBuild: (payload) =>
        Effect.succeed({
          id: "bld-test-1",
          designId: payload.designId,
          designName: "Test Design",
          quantityBuilt: payload.quantityBuilt,
          finishedStockAdded: payload.quantityBuilt,
          totalCostMicros: 50_000,
          status: "active",
          notes: payload.notes,
          builtAt: "2026-12-13T00:00:00.000Z",
          voidedAt: null,
          snapshots: [],
        }),
      voidBuild: (buildId) =>
        Effect.succeed({
          id: buildId,
          designId: "des-test-1",
          designName: "Test Design",
          quantityBuilt: 1,
          finishedStockAdded: 1,
          totalCostMicros: 50_000,
          status: "voided",
          notes: "",
          builtAt: "2026-12-13T00:00:00.000Z",
          voidedAt: "2026-12-13T00:05:00.000Z",
          snapshots: [],
        }),
      preparePhotoFile: (file) =>
        Effect.succeed({
          fileName: file.name,
          mimeType: file.type || "image/jpeg",
          imageBase64: "data:image/jpeg;base64,dGVzdA==",
        }),
      preparePhotoFiles: (files) =>
        Effect.succeed({
          photos: files.map((file, idx) => ({
            id: `draft-test-${idx}`,
            fileName: file.name,
            mimeType: file.type || "image/jpeg",
            dataUrl: "data:image/jpeg;base64,dGVzdA==",
          })),
          failedCount: 0,
        }),
      listSales: () => Effect.succeed({ sales: [], hasMore: false }),
      listExpenses: () => Effect.succeed({ expenses: [], hasMore: false }),
      recordSale: (payload) =>
        Effect.succeed({
          id: "sal-test-1",
          designId: payload.designId,
          designName: "Test Design",
          quantitySold: payload.quantitySold,
          channel: payload.channel,
          stockSource: payload.stockSource ?? "studio",
          commissionId: null,
          clientName: payload.clientName ?? "",
          isCustom: false,
          unitPriceMicros: payload.unitPriceMicros,
          totalRevenueMicros: payload.unitPriceMicros * payload.quantitySold,
          unitCostMicros: 0,
          totalCostMicros: 0,
          status: "active",
          notes: payload.notes,
          soldAt: "2026-12-26T00:00:00.000Z",
          voidedAt: null,
        }),
      voidSale: (saleId) =>
        Effect.succeed({
          id: saleId,
          designId: "des-test-1",
          designName: "Test Design",
          quantitySold: 1,
          channel: "direct",
          stockSource: "studio",
          commissionId: null,
          clientName: "",
          isCustom: false,
          unitPriceMicros: 100_000_000,
          totalRevenueMicros: 100_000_000,
          unitCostMicros: 0,
          totalCostMicros: 0,
          status: "voided",
          notes: "",
          soldAt: "2026-12-26T00:00:00.000Z",
          voidedAt: "2026-12-26T01:00:00.000Z",
        }),
      adjustFinishedStock: (payload) =>
        Effect.succeed({
          design: {
            id: payload.designId,
            name: "Test Design",
            sku: "",
            category: "necklace",
            wholesalePriceMicros: null,
            retailPriceMicros: null,
            finishedStockQty: Math.max(0, payload.deltaQty),
            localStockQty: 0,
            notes: "",
            createdAt: "2026-12-26T00:00:00.000Z",
            updatedAt: "2026-12-26T00:00:00.000Z",
            archivedAt: null,
          },
          recipe: [],
          photos: [],
          unitCostMicros: 0,
          canBuild: 0,
        }),
      transferLocalStock: (payload) =>
        Effect.succeed({
          transfers: payload.items.map((item, idx) => ({
            id: `ltr-test-${idx + 1}`,
            designId: item.designId,
            designName: "Test Design",
            direction: payload.direction,
            quantity: item.quantity,
            studioBalanceAfter: 0,
            localBalanceAfter: item.quantity,
            notes: payload.notes,
            createdAt: "2026-12-26T00:00:00.000Z",
          })),
        }),
      createCommission: (payload) =>
        Effect.succeed({
          id: "com-test-1",
          clientName: payload.clientName,
          kind: payload.kind,
          designId: payload.designId ?? null,
          title: payload.title ?? "Test Commission",
          quantity: payload.quantity,
          unitPriceMicros: payload.unitPriceMicros,
          totalPriceMicros: payload.unitPriceMicros * payload.quantity,
          estimatedCostMicros: payload.manualCostMicros ?? 0,
          builtCostMicros: null,
          materialsDeducted: false,
          status: "pending",
          saleId: null,
          notes: payload.notes,
          createdAt: "2026-12-26T00:00:00.000Z",
          readyAt: null,
          deliveredAt: null,
          cancelledAt: null,
          materials: [],
        }),
      buildCommission: (commissionId) =>
        Effect.succeed({
          id: commissionId,
          clientName: "Clienta Test",
          kind: "custom",
          designId: null,
          title: "Test Commission",
          quantity: 1,
          unitPriceMicros: 100_000_000,
          totalPriceMicros: 100_000_000,
          estimatedCostMicros: 0,
          builtCostMicros: 0,
          materialsDeducted: false,
          status: "ready",
          saleId: null,
          notes: "",
          createdAt: "2026-12-26T00:00:00.000Z",
          readyAt: "2026-12-26T01:00:00.000Z",
          deliveredAt: null,
          cancelledAt: null,
          materials: [],
        }),
      deliverCommission: (payload) =>
        Effect.succeed({
          commission: {
            id: payload.commissionId,
            clientName: "Clienta Test",
            kind: "custom",
            designId: null,
            title: "Test Commission",
            quantity: 1,
            unitPriceMicros: payload.unitPriceMicros ?? 100_000_000,
            totalPriceMicros: payload.unitPriceMicros ?? 100_000_000,
            estimatedCostMicros: 0,
            builtCostMicros: 0,
            materialsDeducted: false,
            status: "delivered",
            saleId: "sal-com-1",
            notes: payload.notes ?? "",
            createdAt: "2026-12-26T00:00:00.000Z",
            readyAt: "2026-12-26T01:00:00.000Z",
            deliveredAt: "2026-12-26T02:00:00.000Z",
            cancelledAt: null,
            materials: [],
          },
          sale: {
            id: "sal-com-1",
            designId: "",
            designName: "Test Commission",
            quantitySold: 1,
            channel: "direct",
            stockSource: "commission",
            commissionId: payload.commissionId,
            clientName: "Clienta Test",
            isCustom: true,
            unitPriceMicros: payload.unitPriceMicros ?? 100_000_000,
            totalRevenueMicros: payload.unitPriceMicros ?? 100_000_000,
            unitCostMicros: 0,
            totalCostMicros: 0,
            status: "active",
            notes: payload.notes ?? "",
            soldAt: "2026-12-26T02:00:00.000Z",
            voidedAt: null,
          },
        }),
      cancelCommission: (commissionId) =>
        Effect.succeed({
          id: commissionId,
          clientName: "Clienta Test",
          kind: "custom",
          designId: null,
          title: "Test Commission",
          quantity: 1,
          unitPriceMicros: 100_000_000,
          totalPriceMicros: 100_000_000,
          estimatedCostMicros: 0,
          builtCostMicros: null,
          materialsDeducted: false,
          status: "cancelled",
          saleId: null,
          notes: "",
          createdAt: "2026-12-26T00:00:00.000Z",
          readyAt: null,
          deliveredAt: null,
          cancelledAt: "2026-12-26T01:00:00.000Z",
          materials: [],
        }),
      createExpense: (payload) =>
        Effect.succeed({
          id: "exp-test-1",
          title: payload.title,
          amountMicros: payload.amountMicros,
          category: payload.category,
          notes: payload.notes,
          incurredAt: "2026-12-26T00:00:00.000Z",
          status: "active",
          voidedAt: null,
        }),
      voidExpense: (expenseId) =>
        Effect.succeed({
          id: expenseId,
          title: "Test Expense",
          amountMicros: 10_000_000,
          category: "packaging",
          notes: "",
          incurredAt: "2026-12-26T00:00:00.000Z",
          status: "voided",
          voidedAt: "2026-12-26T01:00:00.000Z",
        }),
      signOut: Effect.void,
    });
  };
}

export class WorkspaceQuery extends Query.Service<WorkspaceQuery>()(
  "warehouse/Workspace",
  {
    args: {},
    success: WorkspaceSnapshotSchema,
    error: Schema.String,
    staleTime: "30 seconds",
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return () =>
        client.loadWorkspace.pipe(
          Effect.mapError((failure) => failure.message)
        );
    })
  );
}

export class RefreshWorkspaceCommand extends Command.Service<RefreshWorkspaceCommand>()(
  "warehouse/RefreshWorkspace",
  {
    args: {},
    success: Schema.Void,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class LoadMaterialHistoryCommand extends Command.Service<LoadMaterialHistoryCommand>()(
  "warehouse/LoadMaterialHistory",
  {
    args: { materialId: Schema.String },
    success: MaterialHistoryResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ materialId }) =>
        Effect.match(client.loadMaterialHistory(materialId), {
          onSuccess: ({ priceHistory, movements }) => ({
            ok: true as const,
            materialId,
            priceHistory: [...priceHistory],
            movements: [...movements],
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class CreateMaterialCommand extends Command.Service<CreateMaterialCommand>()(
  "warehouse/CreateMaterial",
  {
    args: {
      name: Schema.String,
      category: MaterialCategorySchema,
      supplierName: Schema.String,
      supplierCode: Schema.String,
      unit: MaterialUnitSchema,
      stockQtyMillis: Schema.Finite,
      lowStockThresholdMillis: Schema.Finite,
      currentUnitCostMicros: Schema.Finite,
      notes: Schema.String,
      photo: Schema.NullOr(DesignPhotoUploadSchema),
      copyPhotoFromMaterialId: Schema.NullOr(Schema.String),
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.createMaterial(payload), {
          onSuccess: (m) => ({
            ok: true as const,
            message: `Insumo «${m.name}» guardado.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class UpdateMaterialCommand extends Command.Service<UpdateMaterialCommand>()(
  "warehouse/UpdateMaterial",
  {
    args: {
      materialId: Schema.String,
      name: Schema.String,
      category: MaterialCategorySchema,
      supplierName: Schema.String,
      supplierCode: Schema.String,
      unit: MaterialUnitSchema,
      lowStockThresholdMillis: Schema.Finite,
      currentUnitCostMicros: Schema.Finite,
      notes: Schema.String,
      photoMode: Schema.Literals(["keep", "remove", "replace"]),
      photo: Schema.NullOr(DesignPhotoUploadSchema),
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) => {
        let photoPatch: DesignPhotoUpload | null | undefined;
        if (payload.photoMode === "remove") {
          photoPatch = null;
        } else if (payload.photoMode === "replace" && payload.photo !== null) {
          photoPatch = payload.photo;
        }
        return Effect.match(
          client.updateMaterial({
            materialId: payload.materialId,
            name: payload.name,
            category: payload.category,
            supplierName: payload.supplierName,
            supplierCode: payload.supplierCode,
            unit: payload.unit,
            lowStockThresholdMillis: payload.lowStockThresholdMillis,
            currentUnitCostMicros: payload.currentUnitCostMicros,
            notes: payload.notes,
            photo: photoPatch,
          }),
          {
            onSuccess: (m) => ({
              ok: true as const,
              message: `Insumo «${m.name}» actualizado.`,
            }),
            onFailure: (err) => ({ ok: false as const, message: err.message }),
          }
        );
      };
    })
  );
}

export class DeleteMaterialCommand extends Command.Service<DeleteMaterialCommand>()(
  "warehouse/DeleteMaterial",
  {
    args: { materialId: Schema.String },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ materialId }) =>
        Effect.match(client.deleteMaterial(materialId), {
          onSuccess: (res) => ({
            ok: true as const,
            message: `Insumo «${res.name}» eliminado.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

const ReplaceMaterialDesignQuantityArgSchema = Schema.Struct({
  designId: Schema.String,
  qtyPerUnitMillis: Schema.Finite,
});

export class ReplaceAndDeleteMaterialCommand extends Command.Service<ReplaceAndDeleteMaterialCommand>()(
  "warehouse/ReplaceAndDeleteMaterial",
  {
    args: {
      materialId: Schema.String,
      replacementMaterialId: Schema.String,
      designQuantities: Schema.optional(
        Schema.Array(ReplaceMaterialDesignQuantityArgSchema)
      ),
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.replaceAndDeleteMaterial(payload), {
          onSuccess: (res) => {
            if (res.replacedDesignCount === 0) {
              return {
                ok: true as const,
                message: `Insumo «${res.deletedName}» eliminado.`,
              };
            }
            if (res.replacedDesignCount === 1) {
              return {
                ok: true as const,
                message: `Reemplazamos «${res.deletedName}» por «${res.replacementMaterialName}» en 1 modelo y lo eliminamos.`,
              };
            }
            return {
              ok: true as const,
              message: `Reemplazamos «${res.deletedName}» por «${res.replacementMaterialName}» en ${res.replacedDesignCount} modelos y lo eliminamos.`,
            };
          },
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class AddSupplierCommand extends Command.Service<AddSupplierCommand>()(
  "warehouse/AddSupplier",
  {
    args: { name: Schema.String },
    success: AddSupplierCommandResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ name }) =>
        Effect.match(client.addSupplier(name), {
          onSuccess: (res) => ({
            ok: true as const,
            name: res.name,
            suppliers: [...res.suppliers],
            message: `Local «${res.name}» guardado en la lista.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class RecordPurchaseCommand extends Command.Service<RecordPurchaseCommand>()(
  "warehouse/RecordPurchase",
  {
    args: {
      materialId: Schema.String,
      quantityMillis: Schema.Finite,
      totalCostMicros: Schema.Finite,
      supplierName: Schema.String,
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.recordPurchase(payload), {
          onSuccess: () => ({
            ok: true as const,
            message: "¡Compra guardada! Stock y precio actualizados.",
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class RecordAdjustmentCommand extends Command.Service<RecordAdjustmentCommand>()(
  "warehouse/RecordAdjustment",
  {
    args: {
      materialId: Schema.String,
      deltaQtyMillis: Schema.Finite,
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.recordAdjustment(payload), {
          onSuccess: () => ({
            ok: true as const,
            message: "Stock actualizado.",
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class CreateDesignCommand extends Command.Service<CreateDesignCommand>()(
  "warehouse/CreateDesign",
  {
    args: {
      name: Schema.String,
      sku: Schema.String,
      category: DesignCategorySchema,
      wholesalePriceMicros: Schema.NullOr(Schema.Finite),
      retailPriceMicros: Schema.NullOr(Schema.Finite),
      notes: Schema.String,
      recipe: Schema.Array(
        Schema.Struct({
          materialId: Schema.String,
          qtyPerUnitMillis: Schema.Finite,
          notes: Schema.String,
        })
      ),
      photos: Schema.Array(DesignPhotoUploadSchema),
    },
    success: CreateDesignCommandResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.createDesign(payload), {
          onSuccess: (design) => ({
            ok: true as const,
            design,
            message: `Modelo «${design.design.name}» guardado.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class UpdateDesignCommand extends Command.Service<UpdateDesignCommand>()(
  "warehouse/UpdateDesign",
  {
    args: {
      designId: Schema.String,
      name: Schema.String,
      sku: Schema.String,
      category: DesignCategorySchema,
      wholesalePriceMicros: Schema.NullOr(Schema.Finite),
      retailPriceMicros: Schema.NullOr(Schema.Finite),
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.updateDesign(payload), {
          onSuccess: (d) => ({
            ok: true as const,
            message: `Modelo «${d.design.name}» actualizado.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class SaveRecipeCommand extends Command.Service<SaveRecipeCommand>()(
  "warehouse/SaveRecipe",
  {
    args: {
      designId: Schema.String,
      lines: Schema.Array(
        Schema.Struct({
          materialId: Schema.String,
          qtyPerUnitMillis: Schema.Finite,
          notes: Schema.String,
        })
      ),
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.saveRecipe(payload), {
          onSuccess: (d) => ({
            ok: true as const,
            message: `Materiales de «${d.design.name}» guardados.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class ComputeBatchPlanCommand extends Command.Service<ComputeBatchPlanCommand>()(
  "warehouse/ComputeBatchPlan",
  {
    args: {
      targets: Schema.Array(
        Schema.Struct({
          designId: Schema.String,
          desiredQty: Schema.Finite,
        })
      ),
    },
    success: BatchPlanCommandResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ targets }) =>
        Effect.match(client.computeBatchPlan(targets), {
          onSuccess: (plan) => ({ ok: true as const, plan }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class LogBuildCommand extends Command.Service<LogBuildCommand>()(
  "warehouse/LogBuild",
  {
    args: {
      designId: Schema.String,
      quantityBuilt: Schema.Finite,
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.logBuild(payload), {
          onSuccess: (build) => ({
            ok: true as const,
            message: `¡Listo! Sumamos ${build.quantityBuilt} × ${build.designName} al taller y descontamos sus insumos.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class VoidBuildCommand extends Command.Service<VoidBuildCommand>()(
  "warehouse/VoidBuild",
  {
    args: { buildId: Schema.String },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ buildId }) =>
        Effect.match(client.voidBuild(buildId), {
          onSuccess: (build) => ({
            ok: true as const,
            message: `Deshecho: devolvimos los insumos de «${build.designName}» al stock.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class PreparePhotoFileCommand extends Command.Service<PreparePhotoFileCommand>()(
  "warehouse/PreparePhotoFile",
  {
    args: {
      file: Schema.declare((input): input is File => input instanceof File),
    },
    success: PreparedPhotoResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ file }) =>
        Effect.match(client.preparePhotoFile(file), {
          onSuccess: (prepared) => ({ ok: true as const, ...prepared }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class PreparePhotoFilesCommand extends Command.Service<PreparePhotoFilesCommand>()(
  "warehouse/PreparePhotoFiles",
  {
    args: {
      files: Schema.Array(
        Schema.declare((input): input is File => input instanceof File)
      ),
    },
    success: PreparedPhotoBatchResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ files }) =>
        client.preparePhotoFiles(files).pipe(
          Effect.orElseSucceed(() => ({
            photos: [],
            failedCount: files.length,
          }))
        );
    })
  );
}

export class AddDesignPhotosCommand extends Command.Service<AddDesignPhotosCommand>()(
  "warehouse/AddDesignPhotos",
  {
    args: {
      designId: Schema.String,
      photos: Schema.Array(DesignPhotoUploadSchema),
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.addDesignPhotos(payload), {
          onSuccess: (d) => ({
            ok: true as const,
            message: `Fotos agregadas a «${d.design.name}».`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class DeleteDesignPhotoCommand extends Command.Service<DeleteDesignPhotoCommand>()(
  "warehouse/DeleteDesignPhoto",
  {
    args: {
      designId: Schema.String,
      photoId: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.deleteDesignPhoto(payload), {
          onSuccess: () => ({
            ok: true as const,
            message: "Foto eliminada.",
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class AddDesignTypeCommand extends Command.Service<AddDesignTypeCommand>()(
  "warehouse/AddDesignType",
  {
    args: {
      name: Schema.String,
    },
    success: AddDesignTypeCommandResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ name }) =>
        Effect.match(client.addDesignType(name), {
          onSuccess: (res) => ({
            ok: true as const,
            name: res.name,
            customDesignTypes: [...res.customDesignTypes],
            message: `Tipo «${res.name}» guardado en la lista.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class OlderBuildsCommand extends Command.Service<OlderBuildsCommand>()(
  "warehouse/OlderBuilds",
  {
    args: { builtAt: Schema.String, id: Schema.String },
    success: Schema.NullOr(Schema.Array(BuildRecordSchema)),
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ builtAt, id }) =>
        client.olderBuilds(builtAt, id).pipe(Effect.orElseSucceed(() => null));
    })
  );
}
export class LoadSalesCommand extends Command.Service<LoadSalesCommand>()(
  "warehouse/LoadSales",
  {
    args: {
      requestSeq: Schema.Finite,
      monthKey: Schema.NullOr(Schema.String),
      channel: Schema.NullOr(SaleChannelSchema),
      limit: Schema.Finite,
      cursorSoldAt: Schema.NullOr(Schema.String),
      cursorId: Schema.NullOr(Schema.String),
      append: Schema.Boolean,
    },
    success: SalesPageCommandResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(
          client.listSales({
            monthKey: payload.monthKey,
            channel: payload.channel,
            limit: payload.limit,
            cursorSoldAt: payload.cursorSoldAt,
            cursorId: payload.cursorId,
          }),
          {
            onSuccess: (res) => ({
              ok: true as const,
              requestSeq: payload.requestSeq,
              sales: [...res.sales],
              hasMore: res.hasMore,
              append: payload.append,
            }),
            onFailure: (err) => ({
              ok: false as const,
              requestSeq: payload.requestSeq,
              message: err.message,
            }),
          }
        );
    })
  );
}

export class LoadExpensesCommand extends Command.Service<LoadExpensesCommand>()(
  "warehouse/LoadExpenses",
  {
    args: {
      requestSeq: Schema.Finite,
      monthKey: Schema.NullOr(Schema.String),
      limit: Schema.Finite,
      cursorIncurredAt: Schema.NullOr(Schema.String),
      cursorId: Schema.NullOr(Schema.String),
      append: Schema.Boolean,
    },
    success: ExpensesPageCommandResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(
          client.listExpenses({
            monthKey: payload.monthKey,
            limit: payload.limit,
            cursorIncurredAt: payload.cursorIncurredAt,
            cursorId: payload.cursorId,
          }),
          {
            onSuccess: (res) => ({
              ok: true as const,
              requestSeq: payload.requestSeq,
              expenses: [...res.expenses],
              hasMore: res.hasMore,
              append: payload.append,
            }),
            onFailure: (err) => ({
              ok: false as const,
              requestSeq: payload.requestSeq,
              message: err.message,
            }),
          }
        );
    })
  );
}

export class RecordSaleCommand extends Command.Service<RecordSaleCommand>()(
  "warehouse/RecordSale",
  {
    args: {
      designId: Schema.String,
      quantitySold: Schema.Finite,
      channel: SaleChannelSchema,
      stockSource: Schema.optional(Schema.Literals(["studio", "local"])),
      clientName: Schema.optional(Schema.String),
      unitPriceMicros: Schema.Finite,
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.recordSale(payload), {
          onSuccess: (sale) => ({
            ok: true as const,
            message: `Venta registrada: ${sale.quantitySold} × «${sale.designName}».`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class VoidSaleCommand extends Command.Service<VoidSaleCommand>()(
  "warehouse/VoidSale",
  {
    args: {
      saleId: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ saleId }) =>
        Effect.match(client.voidSale(saleId), {
          onSuccess: (sale) => ({
            ok: true as const,
            message: (() => {
              if (sale.stockSource === "commission") {
                return `Venta anulada: el encargo «${sale.designName}» volvió a Encargos (lista para entregar).`;
              }
              if (sale.stockSource === "local") {
                return `Venta anulada: volvieron ${sale.quantitySold} × «${sale.designName}» al local.`;
              }
              return `Venta anulada: volvieron ${sale.quantitySold} × «${sale.designName}» al taller.`;
            })(),
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class AdjustFinishedStockCommand extends Command.Service<AdjustFinishedStockCommand>()(
  "warehouse/AdjustFinishedStock",
  {
    args: {
      designId: Schema.String,
      deltaQty: Schema.Finite,
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.adjustFinishedStock(payload), {
          onSuccess: (d) => ({
            ok: true as const,
            message: `Stock actualizado: «${d.design.name}» ahora tiene ${d.design.finishedStockQty} en taller.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class SignOutCommand extends Command.Service<SignOutCommand>()(
  "warehouse/SignOut",
  {
    args: {},
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return () =>
        Effect.match(client.signOut, {
          onSuccess: () => ({ ok: true as const, message: "Cerraste sesión." }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class TransferLocalStockCommand extends Command.Service<TransferLocalStockCommand>()(
  "warehouse/TransferLocalStock",
  {
    args: {
      direction: LocalTransferDirectionSchema,
      items: Schema.Array(
        Schema.Struct({
          designId: Schema.String,
          quantity: Schema.Finite,
        })
      ),
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.transferLocalStock(payload), {
          onSuccess: ({ transfers }) => {
            const totalUnits = transfers.reduce(
              (acc, t) => acc + t.quantity,
              0
            );
            const verb =
              payload.direction === "to_local"
                ? "Llevaste al local"
                : "Trajiste al taller";
            return {
              ok: true as const,
              message: `${verb}: ${totalUnits} ${totalUnits === 1 ? "pieza" : "piezas"}.`,
            };
          },
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class CreateCommissionCommand extends Command.Service<CreateCommissionCommand>()(
  "warehouse/CreateCommission",
  {
    args: {
      clientName: Schema.String,
      kind: CommissionKindSchema,
      designId: Schema.optional(Schema.NullOr(Schema.String)),
      title: Schema.optional(Schema.String),
      quantity: Schema.Finite,
      unitPriceMicros: Schema.Finite,
      manualCostMicros: Schema.optional(Schema.Finite),
      materials: Schema.optional(
        Schema.Array(
          Schema.Struct({
            materialId: Schema.String,
            qtyMillis: Schema.Finite,
          })
        )
      ),
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.createCommission(payload), {
          onSuccess: (comm) => ({
            ok: true as const,
            message: `Encargo creado para ${comm.clientName}: «${comm.title}».`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class BuildCommissionCommand extends Command.Service<BuildCommissionCommand>()(
  "warehouse/BuildCommission",
  {
    args: {
      commissionId: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ commissionId }) =>
        Effect.match(client.buildCommission(commissionId), {
          onSuccess: (comm) => ({
            ok: true as const,
            message: comm.materialsDeducted
              ? `Encargo «${comm.title}» armado (insumos descontados).`
              : `Encargo «${comm.title}» marcado como listo.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class DeliverCommissionCommand extends Command.Service<DeliverCommissionCommand>()(
  "warehouse/DeliverCommission",
  {
    args: {
      commissionId: Schema.String,
      unitPriceMicros: Schema.optional(Schema.Finite),
      notes: Schema.optional(Schema.String),
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.deliverCommission(payload), {
          onSuccess: ({ commission }) => ({
            ok: true as const,
            message: `Entregado a ${commission.clientName}: venta directa registrada.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class CancelCommissionCommand extends Command.Service<CancelCommissionCommand>()(
  "warehouse/CancelCommission",
  {
    args: {
      commissionId: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ commissionId }) =>
        Effect.match(client.cancelCommission(commissionId), {
          onSuccess: (comm) => ({
            ok: true as const,
            message: comm.materialsDeducted
              ? `Encargo «${comm.title}» cancelado (insumos devueltos).`
              : `Encargo «${comm.title}» cancelado.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class CreateExpenseCommand extends Command.Service<CreateExpenseCommand>()(
  "warehouse/CreateExpense",
  {
    args: {
      title: Schema.String,
      amountMicros: Schema.Finite,
      category: ShopExpenseCategorySchema,
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.createExpense(payload), {
          onSuccess: (exp) => ({
            ok: true as const,
            message: `Gasto registrado: «${exp.title}».`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class VoidExpenseCommand extends Command.Service<VoidExpenseCommand>()(
  "warehouse/VoidExpense",
  {
    args: {
      expenseId: Schema.String,
    },
    success: SimpleMutationResultSchema,
    invalidates: () => [WorkspaceQuery],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ expenseId }) =>
        Effect.match(client.voidExpense(expenseId), {
          onSuccess: (exp) => ({
            ok: true as const,
            message: `Gasto eliminado: «${exp.title}».`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export const ClaspCommandsLayer = Layer.mergeAll(
  WorkspaceQuery.layer,
  RefreshWorkspaceCommand.layer,
  LoadMaterialHistoryCommand.layer,
  CreateMaterialCommand.layer,
  UpdateMaterialCommand.layer,
  DeleteMaterialCommand.layer,
  ReplaceAndDeleteMaterialCommand.layer,
  AddSupplierCommand.layer,
  RecordPurchaseCommand.layer,
  RecordAdjustmentCommand.layer,
  CreateDesignCommand.layer,
  UpdateDesignCommand.layer,
  AddDesignPhotosCommand.layer,
  DeleteDesignPhotoCommand.layer,
  AddDesignTypeCommand.layer,
  SaveRecipeCommand.layer,
  ComputeBatchPlanCommand.layer,
  LogBuildCommand.layer,
  VoidBuildCommand.layer,
  PreparePhotoFileCommand.layer,
  PreparePhotoFilesCommand.layer,
  OlderBuildsCommand.layer,
  LoadSalesCommand.layer,
  LoadExpensesCommand.layer,
  RecordSaleCommand.layer,
  VoidSaleCommand.layer,
  AdjustFinishedStockCommand.layer,
  TransferLocalStockCommand.layer,
  CreateCommissionCommand.layer,
  BuildCommissionCommand.layer,
  DeliverCommissionCommand.layer,
  CancelCommissionCommand.layer,
  CreateExpenseCommand.layer,
  VoidExpenseCommand.layer,
  SignOutCommand.layer
);
