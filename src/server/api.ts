import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema,
} from "effect/http-api";

import {
  BatchPlanResultSchema,
  BuildRecordSchema,
  DesignCategorySchema,
  DesignForecastSchema,
  DesignPhotoUploadSchema,
  DesignWithRecipeSchema,
  MaterialCategorySchema,
  MaterialPriceHistorySchema,
  MaterialSchema,
  MaterialUnitSchema,
  CommissionKindSchema,
  CommissionRecordSchema,
  FinishedStockAdjustmentSchema,
  LocalStockTransferSchema,
  LocalTransferDirectionSchema,
  SaleChannelSchema,
  SaleRecordSchema,
  SessionUserSchema,
  ShopExpenseCategorySchema,
  ShopExpenseSchema,
  StockMovementSchema,
} from "../domain/types.ts";
import { WorkspaceSnapshotSchema } from "../services/ClaspClient.ts";
import {
  BuildAlreadyVoidedError,
  CommissionStateError,
  DbQueryError,
  DbUnavailableError,
  InsufficientFinishedStockError,
  InsufficientStockError,
  NotFoundError,
  SaleAlreadyVoidedError,
  ValidationError,
} from "../services/Db.ts";

export const HealthResponseSchema = Schema.Struct({
  ok: Schema.Boolean,
  runtime: Schema.Literal("effect-ui"),
  dbOk: Schema.Boolean,
  authConfigured: Schema.Boolean,
});

export const MaterialsListResponseSchema = Schema.Struct({
  materials: Schema.Array(MaterialSchema),
});

export const CreateMaterialPayloadSchema = Schema.Struct({
  name: Schema.String,
  category: MaterialCategorySchema,
  supplierName: Schema.String,
  supplierCode: Schema.optional(Schema.String),
  unit: MaterialUnitSchema,
  stockQtyMillis: Schema.Finite,
  lowStockThresholdMillis: Schema.optional(Schema.Finite),
  currentUnitCostMicros: Schema.Finite,
  currency: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  photo: Schema.optional(Schema.NullOr(DesignPhotoUploadSchema)),
  copyPhotoFromMaterialId: Schema.optional(Schema.NullOr(Schema.String)),
});

export const UpdateMaterialPayloadSchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  category: Schema.optional(MaterialCategorySchema),
  supplierName: Schema.optional(Schema.String),
  supplierCode: Schema.optional(Schema.String),
  unit: Schema.optional(MaterialUnitSchema),
  lowStockThresholdMillis: Schema.optional(Schema.Finite),
  currentUnitCostMicros: Schema.optional(Schema.Finite),
  notes: Schema.optional(Schema.String),
  photo: Schema.optional(Schema.NullOr(DesignPhotoUploadSchema)),
  archived: Schema.optional(Schema.Boolean),
});

export const RecordPurchasePayloadSchema = Schema.Struct({
  quantityMillis: Schema.Finite,
  totalCostMicros: Schema.Finite,
  supplierName: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
});

export const RecordPurchaseResponseSchema = Schema.Struct({
  material: MaterialSchema,
  priceHistoryEntry: MaterialPriceHistorySchema,
  movement: StockMovementSchema,
});

export const RecordAdjustmentPayloadSchema = Schema.Struct({
  deltaQtyMillis: Schema.Finite,
  notes: Schema.String,
});

export const RecordAdjustmentResponseSchema = Schema.Struct({
  material: MaterialSchema,
  movement: StockMovementSchema,
});

export const MaterialHistoryResponseSchema = Schema.Struct({
  material: MaterialSchema,
  priceHistory: Schema.Array(MaterialPriceHistorySchema),
  movements: Schema.Array(StockMovementSchema),
});

export const DeleteMaterialResponseSchema = Schema.Struct({
  deletedId: Schema.String,
  name: Schema.String,
});

export const ReplaceMaterialDesignQuantityPayloadSchema = Schema.Struct({
  designId: Schema.String,
  qtyPerUnitMillis: Schema.Finite,
});

export const ReplaceAndDeleteMaterialPayloadSchema = Schema.Struct({
  replacementMaterialId: Schema.String,
  designQuantities: Schema.optional(
    Schema.Array(ReplaceMaterialDesignQuantityPayloadSchema)
  ),
});

export const ReplaceAndDeleteMaterialResponseSchema = Schema.Struct({
  deletedId: Schema.String,
  deletedName: Schema.String,
  replacementMaterialId: Schema.String,
  replacementMaterialName: Schema.String,
  replacedDesignCount: Schema.Finite,
});

export const CreateSupplierPayloadSchema = Schema.Struct({
  name: Schema.String,
});

export const CreateSupplierResponseSchema = Schema.Struct({
  name: Schema.String,
  suppliers: Schema.Array(Schema.String),
});

export const DesignsListResponseSchema = Schema.Struct({
  designs: Schema.Array(DesignWithRecipeSchema),
});

export const RecipeLinePayloadSchema = Schema.Struct({
  materialId: Schema.String,
  qtyPerUnitMillis: Schema.Finite,
  notes: Schema.optional(Schema.String),
});

export const CreateDesignPayloadSchema = Schema.Struct({
  name: Schema.String,
  sku: Schema.optional(Schema.String),
  category: DesignCategorySchema,
  wholesalePriceMicros: Schema.optional(Schema.NullOr(Schema.Finite)),
  retailPriceMicros: Schema.NullOr(Schema.Finite),
  notes: Schema.optional(Schema.String),
  recipe: Schema.optional(Schema.Array(RecipeLinePayloadSchema)),
  photos: Schema.optional(Schema.Array(DesignPhotoUploadSchema)),
  copyPhotoIds: Schema.optional(Schema.Array(Schema.String)),
});

export const AddDesignPhotosPayloadSchema = Schema.Struct({
  photos: Schema.Array(DesignPhotoUploadSchema),
});

export const CreateDesignTypePayloadSchema = Schema.Struct({
  name: Schema.String,
});

export const CreateDesignTypeResponseSchema = Schema.Struct({
  name: Schema.String,
  customDesignTypes: Schema.Array(Schema.String),
});

export const UpdateDesignPayloadSchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  sku: Schema.optional(Schema.String),
  category: Schema.optional(DesignCategorySchema),
  wholesalePriceMicros: Schema.optional(Schema.NullOr(Schema.Finite)),
  retailPriceMicros: Schema.optional(Schema.NullOr(Schema.Finite)),
  notes: Schema.optional(Schema.String),
  archived: Schema.optional(Schema.Boolean),
});

export const SaveRecipePayloadSchema = Schema.Struct({
  lines: Schema.Array(RecipeLinePayloadSchema),
});

export const ForecastResponseSchema = Schema.Struct({
  forecasts: Schema.Array(DesignForecastSchema),
  lowStockMaterials: Schema.Array(MaterialSchema),
  recentBuilds: Schema.Array(BuildRecordSchema),
});

export const BatchPlanPayloadSchema = Schema.Struct({
  targets: Schema.Array(
    Schema.Struct({
      designId: Schema.String,
      desiredQty: Schema.Finite,
    })
  ),
});

export const BuildsListResponseSchema = Schema.Struct({
  builds: Schema.Array(BuildRecordSchema),
});

export const LogBuildPayloadSchema = Schema.Struct({
  designId: Schema.String,
  quantityBuilt: Schema.Finite,
  notes: Schema.optional(Schema.String),
});

export const SalesListResponseSchema = Schema.Struct({
  sales: Schema.Array(SaleRecordSchema),
  hasMore: Schema.Boolean,
});

export const RecordSalePayloadSchema = Schema.Struct({
  designId: Schema.String,
  quantitySold: Schema.Finite,
  channel: SaleChannelSchema,
  stockSource: Schema.optional(Schema.Literals(["studio", "local"])),
  clientName: Schema.optional(Schema.String),
  unitPriceMicros: Schema.Finite,
  notes: Schema.optional(Schema.String),
});

export const TransferLocalStockPayloadSchema = Schema.Struct({
  direction: LocalTransferDirectionSchema,
  items: Schema.Array(
    Schema.Struct({
      designId: Schema.String,
      quantity: Schema.Finite,
    })
  ),
  notes: Schema.optional(Schema.String),
});

export const TransferLocalStockResponseSchema = Schema.Struct({
  transfers: Schema.Array(LocalStockTransferSchema),
});

export const CommissionsListResponseSchema = Schema.Struct({
  commissions: Schema.Array(CommissionRecordSchema),
});

export const CreateCommissionPayloadSchema = Schema.Struct({
  clientName: Schema.String,
  kind: CommissionKindSchema,
  designId: Schema.optional(Schema.NullOr(Schema.String)),
  title: Schema.optional(Schema.String),
  quantity: Schema.optional(Schema.Finite),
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
  notes: Schema.optional(Schema.String),
});

export const DeliverCommissionPayloadSchema = Schema.Struct({
  unitPriceMicros: Schema.optional(Schema.Finite),
  notes: Schema.optional(Schema.String),
});

export const DeliverCommissionResponseSchema = Schema.Struct({
  commission: CommissionRecordSchema,
  sale: SaleRecordSchema,
});

export const ExpensesListResponseSchema = Schema.Struct({
  expenses: Schema.Array(ShopExpenseSchema),
  hasMore: Schema.Boolean,
});

export const CreateExpensePayloadSchema = Schema.Struct({
  title: Schema.String,
  amountMicros: Schema.Finite,
  category: Schema.optional(ShopExpenseCategorySchema),
  notes: Schema.optional(Schema.String),
});

export const AdjustFinishedStockPayloadSchema = Schema.Struct({
  deltaQty: Schema.Finite,
  notes: Schema.optional(Schema.String),
});

export const AdjustFinishedStockResponseSchema = Schema.Struct({
  design: DesignWithRecipeSchema,
  adjustment: FinishedStockAdjustmentSchema,
});

const DB_ERRORS = [
  DbQueryError.pipe(HttpApiSchema.status(500)),
  DbUnavailableError.pipe(HttpApiSchema.status(503)),
] as const;

export class AppApi extends HttpApi.make("warehouse")
  .add(
    HttpApiGroup.make("system")
      .add(
        HttpApiEndpoint.get("health", "/api/health", {
          success: HealthResponseSchema,
        })
      )
      .add(
        HttpApiEndpoint.get("me", "/api/me", {
          success: Schema.NullOr(SessionUserSchema),
        })
      )
      .add(
        HttpApiEndpoint.get("workspace", "/api/workspace", {
          success: WorkspaceSnapshotSchema,
          error: [...DB_ERRORS],
        })
      )
  )
  .add(
    HttpApiGroup.make("materials")
      .add(
        HttpApiEndpoint.get("list", "/api/materials", {
          query: {
            q: Schema.optional(Schema.String),
            category: Schema.optional(MaterialCategorySchema),
            lowStock: Schema.optional(Schema.String),
          },
          success: MaterialsListResponseSchema,
          error: [...DB_ERRORS],
        })
      )
      .add(
        HttpApiEndpoint.post("create", "/api/materials", {
          payload: CreateMaterialPayloadSchema,
          success: MaterialSchema.pipe(HttpApiSchema.status(201)),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.patch("update", "/api/materials/:id", {
          params: { id: Schema.String },
          payload: UpdateMaterialPayloadSchema,
          success: MaterialSchema,
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.delete("remove", "/api/materials/:id", {
          params: { id: Schema.String },
          success: DeleteMaterialResponseSchema,
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.post(
          "replaceAndDelete",
          "/api/materials/:id/replace-and-delete",
          {
            params: { id: Schema.String },
            payload: ReplaceAndDeleteMaterialPayloadSchema,
            success: ReplaceAndDeleteMaterialResponseSchema,
            error: [
              ValidationError.pipe(HttpApiSchema.status(400)),
              NotFoundError.pipe(HttpApiSchema.status(404)),
              ...DB_ERRORS,
            ],
          }
        )
      )
      .add(
        HttpApiEndpoint.post("createSupplier", "/api/suppliers", {
          payload: CreateSupplierPayloadSchema,
          success: CreateSupplierResponseSchema.pipe(HttpApiSchema.status(201)),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.post("purchase", "/api/materials/:id/purchases", {
          params: { id: Schema.String },
          payload: RecordPurchasePayloadSchema,
          success: RecordPurchaseResponseSchema.pipe(HttpApiSchema.status(201)),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.post("adjust", "/api/materials/:id/adjustments", {
          params: { id: Schema.String },
          payload: RecordAdjustmentPayloadSchema,
          success: RecordAdjustmentResponseSchema.pipe(
            HttpApiSchema.status(201)
          ),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.get("history", "/api/materials/:id/history", {
          params: { id: Schema.String },
          success: MaterialHistoryResponseSchema,
          error: [NotFoundError.pipe(HttpApiSchema.status(404)), ...DB_ERRORS],
        })
      )
  )
  .add(
    HttpApiGroup.make("designs")
      .add(
        HttpApiEndpoint.get("list", "/api/designs", {
          success: DesignsListResponseSchema,
          error: [...DB_ERRORS],
        })
      )
      .add(
        HttpApiEndpoint.post("create", "/api/designs", {
          payload: CreateDesignPayloadSchema,
          success: DesignWithRecipeSchema.pipe(HttpApiSchema.status(201)),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.patch("update", "/api/designs/:id", {
          params: { id: Schema.String },
          payload: UpdateDesignPayloadSchema,
          success: DesignWithRecipeSchema,
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.put("saveRecipe", "/api/designs/:id/recipe", {
          params: { id: Schema.String },
          payload: SaveRecipePayloadSchema,
          success: DesignWithRecipeSchema,
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.post("addPhotos", "/api/designs/:id/photos", {
          params: { id: Schema.String },
          payload: AddDesignPhotosPayloadSchema,
          success: DesignWithRecipeSchema.pipe(HttpApiSchema.status(201)),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.delete(
          "deletePhoto",
          "/api/designs/:id/photos/:photoId",
          {
            params: { id: Schema.String, photoId: Schema.String },
            success: DesignWithRecipeSchema,
            error: [
              NotFoundError.pipe(HttpApiSchema.status(404)),
              ...DB_ERRORS,
            ],
          }
        )
      )
      .add(
        HttpApiEndpoint.post("createType", "/api/design-types", {
          payload: CreateDesignTypePayloadSchema,
          success: CreateDesignTypeResponseSchema.pipe(
            HttpApiSchema.status(201)
          ),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            ...DB_ERRORS,
          ],
        })
      )
  )
  .add(
    HttpApiGroup.make("production")
      .add(
        HttpApiEndpoint.get("forecast", "/api/forecast", {
          success: ForecastResponseSchema,
          error: [...DB_ERRORS],
        })
      )
      .add(
        HttpApiEndpoint.post("batchPlan", "/api/forecast/plan", {
          payload: BatchPlanPayloadSchema,
          success: BatchPlanResultSchema,
          error: [...DB_ERRORS],
        })
      )
      .add(
        HttpApiEndpoint.get("listBuilds", "/api/builds", {
          query: {
            cursorBuiltAt: Schema.optional(Schema.String),
            cursorId: Schema.optional(Schema.String),
          },
          success: BuildsListResponseSchema,
          error: [...DB_ERRORS],
        })
      )
      .add(
        HttpApiEndpoint.post("logBuild", "/api/builds", {
          payload: LogBuildPayloadSchema,
          success: BuildRecordSchema.pipe(HttpApiSchema.status(201)),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            InsufficientStockError.pipe(HttpApiSchema.status(409)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.post("voidBuild", "/api/builds/:id/void", {
          params: { id: Schema.String },
          success: BuildRecordSchema,
          error: [
            NotFoundError.pipe(HttpApiSchema.status(404)),
            BuildAlreadyVoidedError.pipe(HttpApiSchema.status(409)),
            InsufficientFinishedStockError.pipe(HttpApiSchema.status(409)),
            ...DB_ERRORS,
          ],
        })
      )
  )
  .add(
    HttpApiGroup.make("sales")
      .add(
        HttpApiEndpoint.get("listSales", "/api/sales", {
          query: {
            month: Schema.optional(Schema.String),
            channel: Schema.optional(SaleChannelSchema),
            limit: Schema.optional(Schema.String),
            cursorSoldAt: Schema.optional(Schema.String),
            cursorId: Schema.optional(Schema.String),
          },
          success: SalesListResponseSchema,
          error: [...DB_ERRORS],
        })
      )
      .add(
        HttpApiEndpoint.post("recordSale", "/api/sales", {
          payload: RecordSalePayloadSchema,
          success: SaleRecordSchema.pipe(HttpApiSchema.status(201)),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            InsufficientFinishedStockError.pipe(HttpApiSchema.status(409)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.post("voidSale", "/api/sales/:id/void", {
          params: { id: Schema.String },
          success: SaleRecordSchema,
          error: [
            NotFoundError.pipe(HttpApiSchema.status(404)),
            SaleAlreadyVoidedError.pipe(HttpApiSchema.status(409)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.post(
          "adjustFinishedStock",
          "/api/designs/:id/finished-stock",
          {
            params: { id: Schema.String },
            payload: AdjustFinishedStockPayloadSchema,
            success: AdjustFinishedStockResponseSchema,
            error: [
              ValidationError.pipe(HttpApiSchema.status(400)),
              NotFoundError.pipe(HttpApiSchema.status(404)),
              InsufficientFinishedStockError.pipe(HttpApiSchema.status(409)),
              ...DB_ERRORS,
            ],
          }
        )
      )
      .add(
        HttpApiEndpoint.post("transferLocalStock", "/api/local-transfers", {
          payload: TransferLocalStockPayloadSchema,
          success: TransferLocalStockResponseSchema.pipe(
            HttpApiSchema.status(201)
          ),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            InsufficientFinishedStockError.pipe(HttpApiSchema.status(409)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.get("listCommissions", "/api/commissions", {
          query: {
            includeClosed: Schema.optional(Schema.String),
          },
          success: CommissionsListResponseSchema,
          error: [...DB_ERRORS],
        })
      )
      .add(
        HttpApiEndpoint.post("createCommission", "/api/commissions", {
          payload: CreateCommissionPayloadSchema,
          success: CommissionRecordSchema.pipe(HttpApiSchema.status(201)),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.post("buildCommission", "/api/commissions/:id/build", {
          params: { id: Schema.String },
          success: CommissionRecordSchema,
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            NotFoundError.pipe(HttpApiSchema.status(404)),
            CommissionStateError.pipe(HttpApiSchema.status(409)),
            InsufficientStockError.pipe(HttpApiSchema.status(409)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.post(
          "deliverCommission",
          "/api/commissions/:id/deliver",
          {
            params: { id: Schema.String },
            payload: DeliverCommissionPayloadSchema,
            success: DeliverCommissionResponseSchema,
            error: [
              ValidationError.pipe(HttpApiSchema.status(400)),
              NotFoundError.pipe(HttpApiSchema.status(404)),
              CommissionStateError.pipe(HttpApiSchema.status(409)),
              ...DB_ERRORS,
            ],
          }
        )
      )
      .add(
        HttpApiEndpoint.post(
          "cancelCommission",
          "/api/commissions/:id/cancel",
          {
            params: { id: Schema.String },
            success: CommissionRecordSchema,
            error: [
              NotFoundError.pipe(HttpApiSchema.status(404)),
              CommissionStateError.pipe(HttpApiSchema.status(409)),
              ...DB_ERRORS,
            ],
          }
        )
      )
      .add(
        HttpApiEndpoint.get("listExpenses", "/api/expenses", {
          query: {
            month: Schema.optional(Schema.String),
            limit: Schema.optional(Schema.String),
            cursorIncurredAt: Schema.optional(Schema.String),
            cursorId: Schema.optional(Schema.String),
          },
          success: ExpensesListResponseSchema,
          error: [...DB_ERRORS],
        })
      )
      .add(
        HttpApiEndpoint.post("createExpense", "/api/expenses", {
          payload: CreateExpensePayloadSchema,
          success: ShopExpenseSchema.pipe(HttpApiSchema.status(201)),
          error: [
            ValidationError.pipe(HttpApiSchema.status(400)),
            ...DB_ERRORS,
          ],
        })
      )
      .add(
        HttpApiEndpoint.post("voidExpense", "/api/expenses/:id/void", {
          params: { id: Schema.String },
          success: ShopExpenseSchema,
          error: [NotFoundError.pipe(HttpApiSchema.status(404)), ...DB_ERRORS],
        })
      )
  ) {}
