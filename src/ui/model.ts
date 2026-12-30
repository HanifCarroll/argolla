import { UiSchema } from "@effect/ui";
import { Option, Schema } from "effect";

import {
  BuildRecordSchema,
  BatchPlanResultSchema,
  DesignCategorySchema,
  DesignWithRecipeSchema,
  MaterialCategorySchema,
  MaterialPriceHistorySchema,
  MaterialUnitSchema,
  CommissionKindSchema,
  LocalTransferDirectionSchema,
  SaleChannelSchema,
  SaleRecordSchema,
  ShopExpenseSchema,
  ShopExpenseCategorySchema,
  StockMovementSchema,
  formatUnitShort,
  toCostMicros,
  toQtyMillis,
  type Material,
} from "../domain/types.ts";
import { AppRoute } from "../routes.ts";
import {
  DraftDesignPhotoSchema,
  type WorkspaceSnapshot,
} from "../services/ClaspClient.ts";

export const MaterialGroupModeSchema = Schema.Literals([
  "category",
  "supplier",
]);
export type MaterialGroupMode = typeof MaterialGroupModeSchema.Type;

export const DesignBrowseState = UiSchema.TaggedEnum({
  Shelves: {},
  CategoryGrid: { category: Schema.String },
  Detail: {
    designId: Schema.String,
    returnToCategory: Schema.Option(Schema.String),
  },
});
export type DesignBrowseState = typeof DesignBrowseState.Type;

export const MaterialFormStateSchema = Schema.Struct({
  open: Schema.Boolean,
  anchorMaterialId: Schema.NullOr(Schema.String),
  name: Schema.String,
  category: MaterialCategorySchema,
  supplierName: Schema.String,
  customSupplierName: Schema.String,
  savingCustomSupplier: Schema.Boolean,
  supplierCode: Schema.String,
  unit: MaterialUnitSchema,
  stockQty: Schema.String,
  lowStockThreshold: Schema.String,
  costInputMode: Schema.Literals(["total", "unit"]),
  packTotalCost: Schema.String,
  unitCost: Schema.String,
  notes: Schema.String,
  photo: Schema.NullOr(DraftDesignPhotoSchema),
  copyPhotoFromMaterialId: Schema.NullOr(Schema.String),
  copyPhotoPreviewUrl: Schema.NullOr(Schema.String),
  preparingPhoto: Schema.Boolean,
  activePhotoRequestId: Schema.NullOr(Schema.Finite),
});
export type MaterialFormState = typeof MaterialFormStateSchema.Type;

export const MaterialEditFormStateSchema = Schema.Struct({
  materialId: Schema.NullOr(Schema.String),
  name: Schema.String,
  category: MaterialCategorySchema,
  supplierName: Schema.String,
  customSupplierName: Schema.String,
  supplierCode: Schema.String,
  unit: MaterialUnitSchema,
  lowStockThreshold: Schema.String,
  unitCost: Schema.String,
  notes: Schema.String,
  existingPhotoUrl: Schema.NullOr(Schema.String),
  removeExistingPhoto: Schema.Boolean,
  newPhoto: Schema.NullOr(DraftDesignPhotoSchema),
  preparingPhoto: Schema.Boolean,
  activePhotoRequestId: Schema.NullOr(Schema.Finite),
});
export type MaterialEditFormState = typeof MaterialEditFormStateSchema.Type;

export const MaterialDeleteFormStateSchema = Schema.Struct({
  materialId: Schema.NullOr(Schema.String),
  replacementMaterialId: Schema.String,
  replacementMaterialQuery: Schema.String,
  replacementPickerOpen: Schema.Boolean,
  designQuantities: Schema.Record(Schema.String, Schema.String),
});
export type MaterialDeleteFormState = typeof MaterialDeleteFormStateSchema.Type;

export const PurchaseFormStateSchema = Schema.Struct({
  materialId: Schema.NullOr(Schema.String),
  quantity: Schema.String,
  totalCost: Schema.String,
  supplierName: Schema.String,
  notes: Schema.String,
});
export type PurchaseFormState = typeof PurchaseFormStateSchema.Type;

export const AdjustmentFormStateSchema = Schema.Struct({
  materialId: Schema.NullOr(Schema.String),
  direction: Schema.Literals(["add", "remove"]),
  amount: Schema.String,
  notes: Schema.String,
});
export type AdjustmentFormState = typeof AdjustmentFormStateSchema.Type;

export const RecipeDraftLineSchema = Schema.Struct({
  materialId: Schema.String,
  qty: Schema.String,
  notes: Schema.String,
});
export type RecipeDraftLine = typeof RecipeDraftLineSchema.Type;

export const DesignFormStateSchema = Schema.Struct({
  open: Schema.Boolean,
  anchorDesignId: Schema.NullOr(Schema.String),
  name: Schema.String,
  sku: Schema.String,
  category: DesignCategorySchema,
  customCategory: Schema.String,
  savingCustomType: Schema.Boolean,
  wholesalePrice: Schema.String,
  retailPrice: Schema.String,
  notes: Schema.String,
  photos: Schema.Array(DraftDesignPhotoSchema),
  preparingPhotos: Schema.Boolean,
  recipeLines: Schema.Array(RecipeDraftLineSchema),
  addMaterialId: Schema.String,
  addMaterialQuery: Schema.String,
  addMaterialOpen: Schema.Boolean,
  addQty: Schema.String,
});
export type DesignFormState = typeof DesignFormStateSchema.Type;

export const DesignEditFormStateSchema = Schema.Struct({
  designId: Schema.NullOr(Schema.String),
  name: Schema.String,
  sku: Schema.String,
  category: DesignCategorySchema,
  customCategory: Schema.String,
  wholesalePrice: Schema.String,
  retailPrice: Schema.String,
  notes: Schema.String,
});
export type DesignEditFormState = typeof DesignEditFormStateSchema.Type;

export const RecipeEditorStateSchema = Schema.Struct({
  designId: Schema.NullOr(Schema.String),
  lines: Schema.Array(RecipeDraftLineSchema),
  addMaterialId: Schema.String,
  addMaterialQuery: Schema.String,
  addMaterialOpen: Schema.Boolean,
  addQty: Schema.String,
});
export type RecipeEditorState = typeof RecipeEditorStateSchema.Type;

export const StockTabModeSchema = Schema.Literals([
  "in_stock",
  "commissions",
  "sold",
]);
export type StockTabMode = typeof StockTabModeSchema.Type;

export const SalesChannelFilterSchema = Schema.Literals([
  "all",
  "direct",
  "wholesale",
]);
export type SalesChannelFilter = typeof SalesChannelFilterSchema.Type;

export const SellFormStateSchema = Schema.Struct({
  open: Schema.Boolean,
  designId: Schema.NullOr(Schema.String),
  stockSource: Schema.Literals(["studio", "local"]),
  quantity: Schema.String,
  channel: SaleChannelSchema,
  clientName: Schema.String,
  unitPrice: Schema.String,
  notes: Schema.String,
});
export type SellFormState = typeof SellFormStateSchema.Type;

export const FinishedStockAdjustFormStateSchema = Schema.Struct({
  open: Schema.Boolean,
  designId: Schema.String,
  direction: Schema.Literals(["add", "remove"]),
  amount: Schema.String,
  notes: Schema.String,
});
export type FinishedStockAdjustFormState =
  typeof FinishedStockAdjustFormStateSchema.Type;

export const LocalTransferFormStateSchema = Schema.Struct({
  open: Schema.Boolean,
  direction: LocalTransferDirectionSchema,
  quantities: Schema.Record(Schema.String, Schema.String),
  notes: Schema.String,
});
export type LocalTransferFormState = typeof LocalTransferFormStateSchema.Type;

export const CommissionFormStateSchema = Schema.Struct({
  open: Schema.Boolean,
  kind: CommissionKindSchema,
  clientName: Schema.String,
  designId: Schema.String,
  title: Schema.String,
  quantity: Schema.String,
  unitPrice: Schema.String,
  manualCost: Schema.String,
  materials: Schema.Array(RecipeDraftLineSchema),
  addMaterialId: Schema.String,
  addMaterialQuery: Schema.String,
  addMaterialOpen: Schema.Boolean,
  addQty: Schema.String,
  notes: Schema.String,
});
export type CommissionFormState = typeof CommissionFormStateSchema.Type;

export const ExpenseFormStateSchema = Schema.Struct({
  open: Schema.Boolean,
  title: Schema.String,
  amount: Schema.String,
  category: ShopExpenseCategorySchema,
  notes: Schema.String,
});
export type ExpenseFormState = typeof ExpenseFormStateSchema.Type;

export const SalesPageOverrideSchema = Schema.Struct({
  sales: Schema.Array(SaleRecordSchema),
  hasMore: Schema.Boolean,
});
export type SalesPageOverride = typeof SalesPageOverrideSchema.Type;

export const ExpensesPageOverrideSchema = Schema.Struct({
  expenses: Schema.Array(ShopExpenseSchema),
  hasMore: Schema.Boolean,
});
export type ExpensesPageOverride = typeof ExpensesPageOverrideSchema.Type;

export const AppModel = Schema.Struct({
  route: AppRoute,
  darkMode: Schema.Boolean,
  busy: Schema.Boolean,
  salesPageOverride: Schema.NullOr(SalesPageOverrideSchema),
  expensesPageOverride: Schema.NullOr(ExpensesPageOverrideSchema),
  optimisticSuppliers: Schema.NullOr(Schema.Array(Schema.String)),
  optimisticDesignTypes: Schema.NullOr(Schema.Array(Schema.String)),
  optimisticDesign: Schema.NullOr(DesignWithRecipeSchema),
  statusBanner: Schema.Option(
    Schema.Struct({
      tone: Schema.Literals(["success", "error"]),
      message: Schema.String,
    })
  ),

  buildQuantities: Schema.Record(Schema.String, Schema.String),
  showMissing: Schema.Boolean,
  showHistory: Schema.Boolean,
  olderBuilds: Schema.Array(BuildRecordSchema),
  historyEnd: Schema.Boolean,
  linkedMaterial: Schema.Boolean,
  lowOnly: Schema.Boolean,
  batchPlanOpen: Schema.Boolean,
  batchTargets: Schema.Record(Schema.String, Schema.String),
  batchPlanResult: Schema.NullOr(BatchPlanResultSchema),

  materialSearch: Schema.String,
  materialGroupMode: MaterialGroupModeSchema,
  materialGroupOpen: Schema.Record(Schema.String, Schema.Boolean),
  expandedMaterialActionsId: Schema.Option(Schema.String),
  materialForm: MaterialFormStateSchema,
  materialEditForm: MaterialEditFormStateSchema,
  materialPhotoRequestSeq: Schema.Finite,
  materialDeleteForm: MaterialDeleteFormStateSchema,
  purchaseForm: PurchaseFormStateSchema,
  adjustmentForm: AdjustmentFormStateSchema,
  expandedHistoryMaterialId: Schema.NullOr(Schema.String),
  expandedPriceHistory: Schema.Array(MaterialPriceHistorySchema),
  expandedMovements: Schema.Array(StockMovementSchema),

  designSearch: Schema.String,
  designBrowseState: DesignBrowseState,
  designForm: DesignFormStateSchema,
  designEditForm: DesignEditFormStateSchema,
  recipeEditor: RecipeEditorStateSchema,

  stockTabMode: StockTabModeSchema,
  stockSearch: Schema.String,
  stockShowZero: Schema.Boolean,
  salesChannelFilter: SalesChannelFilterSchema,
  salesMonthFilter: Schema.String,
  salesLoading: Schema.Boolean,
  salesLoadError: Schema.NullOr(Schema.String),
  salesRetryAppend: Schema.Boolean,
  salesRequestSeq: Schema.Finite,
  expensesLoading: Schema.Boolean,
  expensesLoadError: Schema.NullOr(Schema.String),
  expensesRetryAppend: Schema.Boolean,
  expensesRequestSeq: Schema.Finite,
  sellForm: SellFormStateSchema,
  finishedStockAdjustForm: FinishedStockAdjustFormStateSchema,
  localTransferForm: LocalTransferFormStateSchema,
  commissionForm: CommissionFormStateSchema,
  expenseForm: ExpenseFormStateSchema,
  confirmingCancelCommissionId: Schema.NullOr(Schema.String),
  confirmingVoidSaleId: Schema.NullOr(Schema.String),
  confirmingVoidExpenseId: Schema.NullOr(Schema.String),
  confirmingDeleteDesignPhoto: Schema.NullOr(
    Schema.Struct({
      designId: Schema.String,
      photoId: Schema.String,
    })
  ),
});
export type AppModel = typeof AppModel.Type;
export type ViewModel = AppModel & {
  readonly workspace: WorkspaceSnapshot;
  readonly staleRefreshError?: string | null;
  readonly staleRefreshWaiting?: boolean;
};

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ToggledTheme: { darkMode: Schema.Boolean },
  DismissedBanner: {},

  RequestedLoadWorkspace: {},
  SyncedWorkspaceQuery: {
    availableSaleMonths: Schema.Array(Schema.String),
  },
  FailedWorkspaceRefresh: {},

  UpdatedBuildQty: { designId: Schema.String, value: Schema.String },
  SteppedBuildQty: { designId: Schema.String, delta: Schema.Finite },
  RequestedLogBuild: { designId: Schema.String, quantityBuilt: Schema.Finite },
  RequestedVoidBuild: { buildId: Schema.String },
  SelectedForecasts: { missing: Schema.Boolean },
  ToggledBuildHistory: {},
  RequestedOlderBuilds: { builtAt: Schema.String, id: Schema.String },
  ReceivedOlderBuilds: {
    cursorId: Schema.String,
    rows: Schema.NullOr(Schema.Array(BuildRecordSchema)),
  },
  SetLowOnly: { low: Schema.Boolean },
  OpenedSupplies: {
    view: Schema.Literals(["planner", "low", "material"]),
    materialId: Schema.optional(Schema.String),
  },
  LinkedDesign: { designId: Schema.String },
  ToggledBatchPlanner: {},
  UpdatedBatchTarget: { designId: Schema.String, value: Schema.String },
  RequestedComputeBatchPlan: {},
  CompletedBatchPlan: {
    ok: Schema.Boolean,
    plan: Schema.NullOr(BatchPlanResultSchema),
    error: Schema.Option(Schema.String),
  },

  UpdatedMaterialSearch: { value: Schema.String },
  SetMaterialGroupMode: { mode: MaterialGroupModeSchema },
  ToggledMaterialGroup: { key: Schema.String, currentlyOpen: Schema.Boolean },
  ToggledMaterialActions: { materialId: Schema.String },
  ToggledNewMaterialForm: {},
  DuplicatedMaterial: { materialId: Schema.String },
  SetMaterialCostMode: { mode: Schema.Literals(["total", "unit"]) },
  UpdatedNewMaterialField: { field: Schema.String, value: Schema.String },
  PickedNewMaterialPhoto: {
    file: Schema.declare((u): u is File => u instanceof File),
  },
  RejectedMaterialPhoto: { reason: Schema.String },
  CompletedPrepareNewMaterialPhoto: {
    ok: Schema.Boolean,
    requestId: Schema.Finite,
    fileName: Schema.String,
    mimeType: Schema.String,
    dataUrl: Schema.String,
    error: Schema.Option(Schema.String),
  },
  RemovedNewMaterialPhoto: {},
  SubmittedNewSupplier: {},
  CompletedAddSupplier: {
    ok: Schema.Boolean,
    name: Schema.String,
    suppliers: Schema.Array(Schema.String),
    message: Schema.String,
  },
  SubmittedNewMaterial: {},

  RequestedConfirmDeleteMaterial: { materialId: Schema.String },
  CancelledDeleteMaterial: {},
  ConfirmedDeleteMaterial: { materialId: Schema.String },
  ToggledDeleteReplacementPicker: { open: Schema.Boolean },
  PickedDeleteReplacementMaterial: {
    materialId: Schema.Option(Schema.String),
  },
  UpdatedDeleteReplacementQuery: {
    query: Schema.String,
    clearSelection: Schema.Boolean,
  },
  UpdatedDeleteReplacementDesignQty: {
    designId: Schema.String,
    value: Schema.String,
  },
  ConfirmedReplaceAndDeleteMaterial: {},

  OpenedMaterialEditor: { materialId: Schema.String },
  ClosedMaterialEditor: {},
  UpdatedEditMaterialField: { field: Schema.String, value: Schema.String },
  PickedEditMaterialPhoto: {
    file: Schema.declare((u): u is File => u instanceof File),
  },
  CompletedPrepareEditMaterialPhoto: {
    ok: Schema.Boolean,
    requestId: Schema.Finite,
    materialId: Schema.String,
    fileName: Schema.String,
    mimeType: Schema.String,
    dataUrl: Schema.String,
    error: Schema.Option(Schema.String),
  },
  RemovedEditMaterialPhoto: {},
  SubmittedEditMaterial: {},

  OpenedPurchaseForm: {
    materialId: Schema.String,
    supplierName: Schema.String,
  },
  ClosedPurchaseForm: {},
  UpdatedPurchaseField: { field: Schema.String, value: Schema.String },
  SubmittedPurchase: {},

  OpenedAdjustmentForm: { materialId: Schema.String },
  ClosedAdjustmentForm: {},
  SetAdjustmentDirection: { direction: Schema.Literals(["add", "remove"]) },
  UpdatedAdjustmentField: { field: Schema.String, value: Schema.String },
  SubmittedAdjustment: {},

  RequestedToggleHistory: { materialId: Schema.String },
  CompletedLoadHistory: {
    ok: Schema.Boolean,
    materialId: Schema.String,
    priceHistory: Schema.Array(MaterialPriceHistorySchema),
    movements: Schema.Array(StockMovementSchema),
    error: Schema.Option(Schema.String),
  },

  UpdatedDesignSearch: { value: Schema.String },
  OpenedDesignCategory: { category: Schema.String },
  ClosedDesignCategory: {},
  OpenedDesignDetail: {
    designId: Schema.String,
    returnToCategory: Schema.Option(Schema.String),
  },
  ClosedDesignDetail: {},
  ToggledNewDesignForm: {},
  DuplicatedDesign: { designId: Schema.String },
  UpdatedNewDesignField: { field: Schema.String, value: Schema.String },
  ToggledNewDesignMaterialPicker: { open: Schema.Boolean },
  PickedNewDesignMaterial: { materialId: Schema.Option(Schema.String) },
  UpdatedNewDesignMaterialQuery: {
    query: Schema.String,
    clearSelection: Schema.Boolean,
  },
  UpdatedNewDesignRecipeAddQty: { value: Schema.String },
  AddedNewDesignRecipeLine: {},
  UpdatedNewDesignRecipeLineQty: {
    materialId: Schema.String,
    value: Schema.String,
  },
  RemovedNewDesignRecipeLine: { materialId: Schema.String },
  SubmittedNewDesignType: {},
  CompletedAddDesignType: {
    ok: Schema.Boolean,
    name: Schema.String,
    customDesignTypes: Schema.Array(Schema.String),
    message: Schema.String,
  },
  PickedDesignPhotos: {
    files: Schema.Array(Schema.declare((u): u is File => u instanceof File)),
  },
  RejectedDesignPhotos: { reason: Schema.String },
  CompletedPrepareDesignPhotos: {
    photos: Schema.Array(DraftDesignPhotoSchema),
    failedCount: Schema.Finite,
  },
  RemovedDraftDesignPhoto: { photoId: Schema.String },
  PickedExistingDesignPhotos: {
    designId: Schema.String,
    files: Schema.Array(Schema.declare((u): u is File => u instanceof File)),
  },
  CompletedPrepareExistingDesignPhotos: {
    designId: Schema.String,
    photos: Schema.Array(DraftDesignPhotoSchema),
    failedCount: Schema.Finite,
  },
  RequestedConfirmDeleteDesignPhoto: {
    designId: Schema.String,
    photoId: Schema.String,
  },
  DismissedConfirmDeleteDesignPhoto: {},
  RequestedDeleteDesignPhoto: {
    designId: Schema.String,
    photoId: Schema.String,
  },
  SubmittedNewDesign: {},
  CompletedCreateDesign: {
    ok: Schema.Boolean,
    design: Schema.NullOr(DesignWithRecipeSchema),
    message: Schema.String,
  },

  OpenedDesignEditor: { designId: Schema.String },
  ClosedDesignEditor: {},
  UpdatedEditDesignField: { field: Schema.String, value: Schema.String },
  SubmittedEditDesign: {},

  OpenedRecipeEditor: { designId: Schema.String },
  ClosedRecipeEditor: {},
  UpdatedRecipeAddField: { field: Schema.String, value: Schema.String },
  ToggledRecipeMaterialPicker: { open: Schema.Boolean },
  PickedRecipeMaterial: { materialId: Schema.Option(Schema.String) },
  UpdatedRecipeMaterialQuery: {
    query: Schema.String,
    clearSelection: Schema.Boolean,
  },
  AddedRecipeDraftLine: {},
  UpdatedRecipeLineQty: { materialId: Schema.String, value: Schema.String },
  RemovedRecipeDraftLine: { materialId: Schema.String },
  SubmittedRecipe: {},

  SelectedStockTabMode: { mode: StockTabModeSchema },
  UpdatedStockSearch: { value: Schema.String },
  ToggledStockShowZero: {},
  SelectedSalesChannelFilter: { channel: SalesChannelFilterSchema },
  SelectedSalesMonthFilter: { monthKey: Schema.String },
  RequestedLoadMoreSales: {},
  RequestedRetrySales: {},
  CompletedLoadSales: {
    ok: Schema.Boolean,
    requestSeq: Schema.Finite,
    sales: Schema.Array(SaleRecordSchema),
    hasMore: Schema.Boolean,
    append: Schema.Boolean,
    error: Schema.Option(Schema.String),
  },
  RequestedLoadMoreExpenses: {},
  RequestedRetryExpenses: {},
  CompletedLoadExpenses: {
    ok: Schema.Boolean,
    requestSeq: Schema.Finite,
    expenses: Schema.Array(ShopExpenseSchema),
    hasMore: Schema.Boolean,
    append: Schema.Boolean,
    error: Schema.Option(Schema.String),
  },

  OpenedSellModal: {
    designId: Schema.String,
    stockSource: Schema.optional(Schema.Literals(["studio", "local"])),
  },
  ClosedSellModal: {},
  SteppedSellQty: { delta: Schema.Finite },
  SelectedSellChannel: { channel: SaleChannelSchema },
  UpdatedSellField: {
    field: Schema.Literals(["quantity", "unitPrice", "clientName", "notes"]),
    value: Schema.String,
  },
  SubmittedSale: {},
  RequestedConfirmVoidSale: { saleId: Schema.String },
  DismissedConfirmVoidSale: {},
  RequestedVoidSale: { saleId: Schema.String },

  OpenedLocalTransferModal: {
    direction: LocalTransferDirectionSchema,
    designId: Schema.optional(Schema.NullOr(Schema.String)),
  },
  ClosedLocalTransferModal: {},
  UpdatedLocalTransferQty: {
    designId: Schema.String,
    value: Schema.String,
  },
  SteppedLocalTransferQty: {
    designId: Schema.String,
    delta: Schema.Finite,
  },
  UpdatedLocalTransferNotes: { value: Schema.String },
  SubmittedLocalTransfer: {},

  OpenedCommissionModal: {
    kind: Schema.optional(CommissionKindSchema),
  },
  ClosedCommissionModal: {},
  SelectedCommissionKind: { kind: CommissionKindSchema },
  UpdatedCommissionField: {
    field: Schema.Literals([
      "clientName",
      "designId",
      "title",
      "quantity",
      "unitPrice",
      "manualCost",
      "addMaterialQuery",
      "addQty",
      "notes",
    ]),
    value: Schema.String,
  },
  OpenedCommissionMaterialPicker: {},
  SelectedCommissionMaterialOption: { materialId: Schema.String },
  AddedCommissionMaterialLine: {},
  UpdatedCommissionMaterialQty: {
    materialId: Schema.String,
    value: Schema.String,
  },
  RemovedCommissionMaterialLine: { materialId: Schema.String },
  SubmittedCommission: {},
  RequestedBuildCommission: { commissionId: Schema.String },
  RequestedDeliverCommission: { commissionId: Schema.String },
  RequestedConfirmCancelCommission: { commissionId: Schema.String },
  DismissedConfirmCancelCommission: {},
  RequestedCancelCommission: { commissionId: Schema.String },

  OpenedExpenseModal: {},
  ClosedExpenseModal: {},
  UpdatedExpenseField: {
    field: Schema.Literals(["title", "amount", "category", "notes"]),
    value: Schema.String,
  },
  SubmittedExpense: {},
  RequestedConfirmVoidExpense: { expenseId: Schema.String },
  DismissedConfirmVoidExpense: {},
  RequestedVoidExpense: { expenseId: Schema.String },

  OpenedFinishedStockAdjustModal: {
    designId: Schema.NullOr(Schema.String),
  },
  ClosedFinishedStockAdjustModal: {},
  SteppedFinishedStockAdjustAmount: { delta: Schema.Finite },
  UpdatedFinishedStockAdjustField: {
    field: Schema.Literals(["designId", "direction", "amount", "notes"]),
    value: Schema.String,
  },
  SubmittedFinishedStockAdjust: {},

  CompletedMutation: {
    ok: Schema.Boolean,
    message: Schema.String,
    resetScope: Schema.optional(
      Schema.Literals([
        "all",
        "deleteMaterial",
        "sell",
        "finishedStockAdjust",
        "localTransfer",
        "commission",
        "expense",
      ])
    ),
  },
});
export type AppMessage = typeof AppMessage.Type;

export const EMPTY_MATERIAL_FORM: MaterialFormState = {
  open: false,
  anchorMaterialId: null,
  name: "",
  category: "pearl",
  supplierName: "",
  customSupplierName: "",
  savingCustomSupplier: false,
  supplierCode: "",
  unit: "pcs",
  stockQty: "",
  lowStockThreshold: "",
  costInputMode: "total",
  packTotalCost: "",
  unitCost: "",
  notes: "",
  photo: null,
  copyPhotoFromMaterialId: null,
  copyPhotoPreviewUrl: null,
  preparingPhoto: false,
  activePhotoRequestId: null,
};

export const EMPTY_MATERIAL_DELETE_FORM: MaterialDeleteFormState = {
  materialId: null,
  replacementMaterialId: "",
  replacementMaterialQuery: "",
  replacementPickerOpen: false,
  designQuantities: {},
};

export const EMPTY_MATERIAL_EDIT_FORM: MaterialEditFormState = {
  materialId: null,
  name: "",
  category: "pearl",
  supplierName: "",
  customSupplierName: "",
  supplierCode: "",
  unit: "pcs",
  lowStockThreshold: "0",
  unitCost: "",
  notes: "",
  existingPhotoUrl: null,
  removeExistingPhoto: false,
  newPhoto: null,
  preparingPhoto: false,
  activePhotoRequestId: null,
};

export const EMPTY_PURCHASE_FORM: PurchaseFormState = {
  materialId: null,
  quantity: "",
  totalCost: "",
  supplierName: "",
  notes: "",
};

export const EMPTY_ADJUSTMENT_FORM: AdjustmentFormState = {
  materialId: null,
  direction: "remove",
  amount: "",
  notes: "",
};

export const EMPTY_DESIGN_FORM: DesignFormState = {
  open: false,
  anchorDesignId: null,
  name: "",
  sku: "",
  category: "necklace",
  customCategory: "",
  savingCustomType: false,
  wholesalePrice: "",
  retailPrice: "",
  notes: "",
  photos: [],
  preparingPhotos: false,
  recipeLines: [],
  addMaterialId: "",
  addMaterialQuery: "",
  addMaterialOpen: false,
  addQty: "",
};

export const EMPTY_DESIGN_EDIT_FORM: DesignEditFormState = {
  designId: null,
  name: "",
  sku: "",
  category: "necklace",
  customCategory: "",
  wholesalePrice: "",
  retailPrice: "",
  notes: "",
};

export const EMPTY_RECIPE_EDITOR: RecipeEditorState = {
  designId: null,
  lines: [],
  addMaterialId: "",
  addMaterialQuery: "",
  addMaterialOpen: false,
  addQty: "",
};

export const EMPTY_SELL_FORM: SellFormState = {
  open: false,
  designId: null,
  stockSource: "studio",
  quantity: "1",
  channel: "direct",
  clientName: "",
  unitPrice: "",
  notes: "",
};

export const EMPTY_FINISHED_STOCK_ADJUST_FORM: FinishedStockAdjustFormState = {
  open: false,
  designId: "",
  direction: "add",
  amount: "1",
  notes: "",
};

export const EMPTY_LOCAL_TRANSFER_FORM: LocalTransferFormState = {
  open: false,
  direction: "to_local",
  quantities: {},
  notes: "",
};

export const EMPTY_COMMISSION_FORM: CommissionFormState = {
  open: false,
  kind: "catalog",
  clientName: "",
  designId: "",
  title: "",
  quantity: "1",
  unitPrice: "",
  manualCost: "",
  materials: [],
  addMaterialId: "",
  addMaterialQuery: "",
  addMaterialOpen: false,
  addQty: "",
  notes: "",
};

export const EMPTY_EXPENSE_FORM: ExpenseFormState = {
  open: false,
  title: "",
  amount: "",
  category: "packaging",
  notes: "",
};

const DATA_URL_BASE64_PREFIX = /^data:[^;,]+;base64,/iu;

export const normalizePhotoDataUrl = (
  mimeType: string,
  raw: string
): string => {
  const trimmed = raw.trim();
  if (DATA_URL_BASE64_PREFIX.test(trimmed)) {
    return trimmed;
  }
  const cleanMime =
    (mimeType.split(";")[0] ?? "").trim().toLowerCase() || "image/jpeg";
  return `data:${cleanMime};base64,${trimmed}`;
};

const STRICT_INT_RE = /^\d+$/u;

export const parseStrictPositiveInt = (raw: string): Option.Option<number> => {
  const trimmed = raw.trim();
  if (!STRICT_INT_RE.test(trimmed)) return Option.none();
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num <= 0) return Option.none();
  return Option.some(num);
};

const normalizeDecimalInput = (raw: string): string =>
  raw.trim().replace(",", ".");

export const parsePositiveDecimal = (raw: string): Option.Option<number> => {
  const normalized = normalizeDecimalInput(raw);
  if (normalized.length === 0) return Option.none();
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return Option.none();
  return Option.some(num);
};

export const parseNonNegativeDecimal = (raw: string): Option.Option<number> => {
  const normalized = normalizeDecimalInput(raw);
  if (normalized.length === 0) return Option.none();
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return Option.none();
  return Option.some(num);
};

export const parseSignedDecimal = (raw: string): Option.Option<number> => {
  const normalized = normalizeDecimalInput(raw);
  if (normalized.length === 0) return Option.none();
  const num = Number(normalized);
  if (!Number.isFinite(num) || num === 0) return Option.none();
  return Option.some(num);
};

export const toQtyMillisChecked = (raw: string): Option.Option<number> =>
  Option.filter(
    Option.map(parsePositiveDecimal(raw), toQtyMillis),
    (qty) => qty > 0
  );

export const toNonNegQtyMillisChecked = (raw: string): Option.Option<number> =>
  Option.map(parseNonNegativeDecimal(raw), toQtyMillis);

export const toCostMicrosChecked = (raw: string): Option.Option<number> =>
  Option.map(parseNonNegativeDecimal(raw), toCostMicros);

export const computeMaterialUnitCostMicros = (
  form: MaterialFormState
): Option.Option<number> => {
  if (form.costInputMode === "unit") {
    const raw = form.unitCost.trim();
    if (raw === "") return Option.some(0);
    return toCostMicrosChecked(raw);
  }
  const rawTotal = form.packTotalCost.trim();
  if (rawTotal === "") return Option.some(0);
  const totalOpt = parseNonNegativeDecimal(rawTotal);
  if (Option.isNone(totalOpt)) return Option.none();
  if (totalOpt.value === 0) return Option.some(0);
  const qtyOpt = parsePositiveDecimal(form.stockQty);
  if (Option.isNone(qtyOpt)) return Option.none();
  return Option.some(toCostMicros(totalOpt.value / qtyOpt.value));
};

export const formatInputQty = (millis: number): string => {
  const value = millis / 1000;
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(3).replace(/\.?0+$/u, "");
};

export const formatInputMoney = (micros: number | null): string => {
  if (micros === null) return "";
  const value = micros / 10_000;
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(2).replace(/\.?0+$/u, "");
};

export const effectiveDraftRecipeLines = (
  lines: ReadonlyArray<RecipeDraftLine>,
  addMaterialId: string,
  addQty: string
): ReadonlyArray<RecipeDraftLine> => {
  const pendingMatId = addMaterialId.trim();
  const pendingQtyOpt = toQtyMillisChecked(addQty);
  if (
    pendingMatId.length === 0 ||
    Option.isNone(pendingQtyOpt) ||
    lines.some((line) => line.materialId === pendingMatId)
  ) {
    return lines;
  }
  return [
    ...lines,
    { materialId: pendingMatId, qty: addQty.trim(), notes: "" },
  ];
};

export const computeDraftRecipeCostMicros = (
  lines: ReadonlyArray<RecipeDraftLine>,
  materialsById: ReadonlyMap<string, { readonly currentUnitCostMicros: number }>
): number => {
  let total = 0;
  for (const line of lines) {
    const qtyOpt = toQtyMillisChecked(line.qty);
    const mat = materialsById.get(line.materialId);
    if (Option.isSome(qtyOpt) && mat) {
      total += Math.round((qtyOpt.value * mat.currentUnitCostMicros) / 1000);
    }
  }
  return total;
};

export const normalizeSearchText = (value: string): string =>
  value
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();

export const formatMaterialOptionLabel = (
  material: Pick<Material, "name" | "unit">
): string => `${material.name} (${formatUnitShort(material.unit)})`;

export const filterRecipeMaterials = (
  materials: ReadonlyArray<Material>,
  query: string
): ReadonlyArray<Material> => {
  const normalized = normalizeSearchText(query);
  if (normalized.length === 0) return materials;
  const tokens = normalized.split(/\s+/u).filter((token) => token.length > 0);
  if (tokens.length === 0) return materials;
  return materials.filter((m) => {
    const haystack = normalizeSearchText(
      `${m.name} ${m.supplierName} ${m.supplierCode} ${formatUnitShort(m.unit)} ${m.notes}`
    );
    return tokens.every((token) => haystack.includes(token));
  });
};
