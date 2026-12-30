import { Command, Head, Router } from "@effect/ui";
import { Button, NavigationLinks, Separator, Switch } from "@effect/ui-kit";
import { Html, HtmlHead } from "@effect/ui/html";
import { Option, Schema } from "effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { COPY_ERRORS, normalizeUserErrorMessage } from "./copy/esAr.ts";
import {
  LAST_3_MONTHS_FILTER,
  listAvailableSaleMonthsFromRollups,
  toArgentinaMonthKey,
} from "./domain/sales.ts";
import {
  CUSTOM_DESIGN_CATEGORY_VALUE,
  CUSTOM_SUPPLIER_VALUE,
  MATERIAL_CATEGORIES,
  MATERIAL_UNITS,
  MAX_DESIGN_PHOTOS,
  type MaterialCategory,
  type MaterialUnit,
  type ShopExpenseCategory,
  toQtyMillis,
} from "./domain/types.ts";
import { AppRoute } from "./routes.ts";
import {
  AddDesignPhotosCommand,
  AddDesignTypeCommand,
  AddSupplierCommand,
  ComputeBatchPlanCommand,
  CreateDesignCommand,
  CreateMaterialCommand,
  DeleteDesignPhotoCommand,
  DeleteMaterialCommand,
  ReplaceAndDeleteMaterialCommand,
  EMPTY_WORKSPACE,
  LoadMaterialHistoryCommand,
  LoadExpensesCommand,
  OlderBuildsCommand,
  LoadSalesCommand,
  RefreshWorkspaceCommand,
  SessionUserQuery,
  WorkspaceQuery,
  LogBuildCommand,
  PreparePhotoFileCommand,
  PreparePhotoFilesCommand,
  RecordAdjustmentCommand,
  RecordPurchaseCommand,
  SaveRecipeCommand,
  UpdateDesignCommand,
  UpdateMaterialCommand,
  AdjustFinishedStockCommand,
  BuildCommissionCommand,
  CancelCommissionCommand,
  CreateCommissionCommand,
  CreateExpenseCommand,
  DeliverCommissionCommand,
  RecordSaleCommand,
  TransferLocalStockCommand,
  VoidBuildCommand,
  VoidExpenseCommand,
  VoidSaleCommand,
  type AddDesignTypeCommandResult,
  type AddSupplierCommandResult,
  type BatchPlanCommandResult,
  type CreateDesignCommandResult,
  type MaterialHistoryCommandResult,
  type ExpensesPageCommandResult,
  type SalesPageCommandResult,
  type SimpleMutationResult,
  type WorkspaceSnapshot,
} from "./services/ClaspClient.ts";
import { renderDashboardView } from "./ui/DashboardView.ts";
import { renderDesignsView } from "./ui/DesignsView.ts";
import {
  makeStockIcon,
  makeDesignsIcon,
  makeHomeIcon,
  makeMaterialsIcon,
} from "./ui/icons.ts";
import { renderLoginView } from "./ui/LoginView.ts";
import { renderMaterialsView } from "./ui/MaterialsView.ts";
import {
  AppMessage,
  AppModel,
  DesignBrowseState,
  EMPTY_ADJUSTMENT_FORM,
  EMPTY_DESIGN_EDIT_FORM,
  EMPTY_DESIGN_FORM,
  EMPTY_MATERIAL_DELETE_FORM,
  EMPTY_MATERIAL_EDIT_FORM,
  EMPTY_MATERIAL_FORM,
  EMPTY_PURCHASE_FORM,
  EMPTY_RECIPE_EDITOR,
  formatMaterialOptionLabel,
  EMPTY_COMMISSION_FORM,
  EMPTY_EXPENSE_FORM,
  EMPTY_FINISHED_STOCK_ADJUST_FORM,
  EMPTY_LOCAL_TRANSFER_FORM,
  EMPTY_SELL_FORM,
  computeMaterialUnitCostMicros,
  formatInputMoney,
  formatInputQty,
  normalizePhotoDataUrl,
  parsePositiveDecimal,
  parseStrictPositiveInt,
  toCostMicrosChecked,
  toNonNegQtyMillisChecked,
  toQtyMillisChecked,
  type RecipeDraftLine,
  type ViewModel,
} from "./ui/model.ts";
import {
  renderCommissionModal,
  renderExpenseModal,
  renderFinishedStockAdjustModal,
  renderLocalTransferModal,
  renderSellModal,
  renderStockView,
} from "./ui/StockView.ts";

export { AppMessage, AppModel } from "./ui/model.ts";

const shouldLoadWorkspaceForRoute = (route: AppRoute): boolean =>
  AppRoute.match(route, {
    Home: () => true,
    Materials: () => true,
    Designs: () => true,
    Stock: () => true,
    Login: () => false,
    NotFound: () => false,
  });

const mapSalesPage = (res: SalesPageCommandResult): AppMessage =>
  res.ok
    ? AppMessage.CompletedLoadSales({
        ok: true,
        requestSeq: res.requestSeq,
        sales: [...res.sales],
        hasMore: res.hasMore,
        append: res.append,
        error: Option.none(),
      })
    : AppMessage.CompletedLoadSales({
        ok: false,
        requestSeq: res.requestSeq,
        sales: [],
        hasMore: false,
        append: false,
        error: Option.some(res.message),
      });

const mapExpensesPage = (res: ExpensesPageCommandResult): AppMessage =>
  res.ok
    ? AppMessage.CompletedLoadExpenses({
        ok: true,
        requestSeq: res.requestSeq,
        expenses: [...res.expenses],
        hasMore: res.hasMore,
        append: res.append,
        error: Option.none(),
      })
    : AppMessage.CompletedLoadExpenses({
        ok: false,
        requestSeq: res.requestSeq,
        expenses: [],
        hasMore: false,
        append: false,
        error: Option.some(res.message),
      });

const reconcileSalesMonthFilter = (
  salesMonthFilter: string,
  currentMonthKey: string,
  availableSaleMonths: ReadonlyArray<string>
): string => {
  if (salesMonthFilter === LAST_3_MONTHS_FILTER) return salesMonthFilter;
  if (salesMonthFilter && salesMonthFilter === currentMonthKey) {
    return salesMonthFilter;
  }
  if (salesMonthFilter && availableSaleMonths.includes(salesMonthFilter)) {
    return salesMonthFilter;
  }
  return "";
};

const needsWorkspaceSyncReset = (
  model: AppModel,
  transferChanged: boolean
): boolean =>
  transferChanged ||
  model.salesMonthFilter !== "" ||
  model.salesPageOverride !== null ||
  model.salesLoading ||
  model.salesLoadError !== null ||
  model.salesRetryAppend ||
  model.expensesPageOverride !== null ||
  model.expensesLoading ||
  model.expensesLoadError !== null ||
  model.expensesRetryAppend ||
  model.optimisticSuppliers !== null ||
  model.optimisticDesignTypes !== null ||
  model.optimisticDesign !== null;

const reconcileLocalTransferForm = (
  form: AppModel["localTransferForm"],
  designs: WorkspaceSnapshot["designs"]
): AppModel["localTransferForm"] => {
  if (!form.open) return form;
  const isToLocal = form.direction === "to_local";
  const availById = new Map<string, number>();
  for (const entry of designs) {
    availById.set(
      entry.design.id,
      isToLocal ? entry.design.finishedStockQty : entry.design.localStockQty
    );
  }
  const nextQuantities: Record<string, string> = {};
  let changed = false;
  for (const [designId, raw] of Object.entries(form.quantities)) {
    const avail = availById.get(designId) ?? 0;
    if (avail <= 0) {
      changed = true;
      continue;
    }
    const qtyOpt = parseStrictPositiveInt(raw);
    if (Option.isSome(qtyOpt) && qtyOpt.value > avail) {
      nextQuantities[designId] = String(avail);
      changed = true;
    } else {
      nextQuantities[designId] = raw;
    }
  }
  return changed ? { ...form, quantities: nextQuantities } : form;
};

const mapHistory = (
  materialId: string,
  res: MaterialHistoryCommandResult
): AppMessage =>
  res.ok
    ? AppMessage.CompletedLoadHistory({
        ok: true,
        materialId: res.materialId,
        priceHistory: [...res.priceHistory],
        movements: [...res.movements],
        error: Option.none(),
      })
    : AppMessage.CompletedLoadHistory({
        ok: false,
        materialId,
        priceHistory: [],
        movements: [],
        error: Option.some(res.message),
      });

const mapBatchPlan = (res: BatchPlanCommandResult): AppMessage =>
  res.ok
    ? AppMessage.CompletedBatchPlan({
        ok: true,
        plan: res.plan,
        error: Option.none(),
      })
    : AppMessage.CompletedBatchPlan({
        ok: false,
        plan: null,
        error: Option.some(res.message),
      });

const mapMutation = (
  res: SimpleMutationResult,
  resetScope:
    | "all"
    | "deleteMaterial"
    | "sell"
    | "finishedStockAdjust"
    | "localTransfer"
    | "commission"
    | "expense" = "all"
): AppMessage =>
  AppMessage.CompletedMutation({
    ok: res.ok,
    message: res.message,
    resetScope,
  });

const mapCreateDesign = (res: CreateDesignCommandResult): AppMessage =>
  res.ok
    ? AppMessage.CompletedCreateDesign({
        ok: true,
        design: res.design,
        message: res.message,
      })
    : AppMessage.CompletedCreateDesign({
        ok: false,
        design: null,
        message: res.message,
      });

const resolveMaterialQueryUpdate = (
  prevAddMaterialId: string,
  query: string,
  clearSelection: boolean,
  materials: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly unit: MaterialUnit;
  }>
): { readonly addMaterialId: string; readonly addMaterialQuery: string } => {
  const selected =
    prevAddMaterialId.length > 0
      ? materials.find((m) => m.id === prevAddMaterialId)
      : undefined;
  const shouldClearId =
    clearSelection &&
    prevAddMaterialId.length > 0 &&
    (!selected || formatMaterialOptionLabel(selected) !== query);
  return {
    addMaterialId: shouldClearId ? "" : prevAddMaterialId,
    addMaterialQuery: query,
  };
};

const addDraftRecipeLine = (
  lines: ReadonlyArray<RecipeDraftLine>,
  rawMaterialId: string,
  rawQty: string
):
  | { readonly ok: true; readonly lines: ReadonlyArray<RecipeDraftLine> }
  | { readonly ok: false; readonly message: string } => {
  const matId = rawMaterialId.trim();
  if (matId.length === 0) {
    return { ok: false, message: "Elegí un insumo de la lista." };
  }
  const qtyOpt = parsePositiveDecimal(rawQty);
  if (Option.isNone(qtyOpt)) {
    return { ok: false, message: "Ingresá una cantidad mayor a 0." };
  }
  if (lines.some((l) => l.materialId === matId)) {
    return {
      ok: false,
      message: "Ese insumo ya está en la lista. Cambiale el número ahí arriba.",
    };
  }
  return {
    ok: true,
    lines: [...lines, { materialId: matId, qty: rawQty.trim(), notes: "" }],
  };
};

interface ParsedRecipeLine {
  readonly materialId: string;
  readonly qtyPerUnitMillis: number;
  readonly notes: string;
}

const parseRecipeSubmission = (
  lines: ReadonlyArray<RecipeDraftLine>,
  rawAddMaterialId: string,
  rawAddQty: string
):
  | { readonly ok: true; readonly lines: ReadonlyArray<ParsedRecipeLine> }
  | { readonly ok: false; readonly message: string } => {
  const parsed: Array<ParsedRecipeLine> = [];
  for (const line of lines) {
    const qtyOpt = toQtyMillisChecked(line.qty);
    if (Option.isNone(qtyOpt)) {
      return {
        ok: false,
        message: "Cada material necesita una cantidad mayor a 0.",
      };
    }
    parsed.push({
      materialId: line.materialId,
      qtyPerUnitMillis: qtyOpt.value,
      notes: line.notes,
    });
  }

  const pendingMatId = rawAddMaterialId.trim();
  const pendingQtyRaw = rawAddQty.trim();
  if (pendingMatId.length > 0 || pendingQtyRaw.length > 0) {
    if (pendingMatId.length === 0) {
      return {
        ok: false,
        message:
          "Elegí un insumo de la lista para esa cantidad (o dejala vacía).",
      };
    }
    if (parsed.some((line) => line.materialId === pendingMatId)) {
      return {
        ok: false,
        message:
          "Ese insumo ya está en la lista. Cambiale el número ahí arriba.",
      };
    }
    const pendingQtyOpt = toQtyMillisChecked(pendingQtyRaw);
    if (Option.isNone(pendingQtyOpt)) {
      return {
        ok: false,
        message:
          "Ingresá una cantidad mayor a 0 para el insumo elegido (o limpialo antes de guardar).",
      };
    }
    parsed.push({
      materialId: pendingMatId,
      qtyPerUnitMillis: pendingQtyOpt.value,
      notes: "",
    });
  }

  return { ok: true, lines: parsed };
};

const mapAddDesignType = (res: AddDesignTypeCommandResult): AppMessage =>
  res.ok
    ? AppMessage.CompletedAddDesignType({
        ok: true,
        name: res.name,
        customDesignTypes: [...res.customDesignTypes],
        message: res.message,
      })
    : AppMessage.CompletedAddDesignType({
        ok: false,
        name: "",
        customDesignTypes: [],
        message: res.message,
      });

const mapAddSupplier = (res: AddSupplierCommandResult): AppMessage =>
  res.ok
    ? AppMessage.CompletedAddSupplier({
        ok: true,
        name: res.name,
        suppliers: [...res.suppliers],
        message: res.message,
      })
    : AppMessage.CompletedAddSupplier({
        ok: false,
        name: "",
        suppliers: [],
        message: res.message,
      });

const matchCanonicalSupplier = (
  raw: string,
  suppliers: ReadonlyArray<string>
): string => {
  const lower = raw.trim().toLowerCase();
  if (lower.length === 0) return "";
  return suppliers.find((s) => s.toLowerCase() === lower) ?? raw.trim();
};

const rejectPhotoMessage = (reason: string): string => {
  if (reason === "invalid-type") {
    return "Solo podés subir imágenes (JPG, PNG o WebP).";
  }
  if (reason === "file-too-large") {
    return "Esa foto es demasiado pesada. Probá con una más liviana o sacala en calidad estándar.";
  }
  if (reason === "too-many-files") {
    return `Podés subir hasta ${MAX_DESIGN_PHOTOS} fotos por modelo.`;
  }
  return COPY_ERRORS.photoFallback;
};

const routeTitle = (route: AppRoute): string =>
  AppRoute.match(route, {
    Home: () => "Qué podés armar — Warehouse",
    Materials: () => "Insumos — Warehouse",
    Designs: () => "Modelos — Warehouse",
    Stock: () => "Stock y ventas — Warehouse",
    Login: () => "Ingresar — Warehouse",
    NotFound: () => "Página no encontrada — Warehouse",
  });

const ensureDesignDetailState = (
  current: DesignBrowseState,
  designId: string
): DesignBrowseState =>
  DesignBrowseState.match(current, {
    Shelves: () =>
      DesignBrowseState.Detail({
        designId,
        returnToCategory: Option.none(),
      }),
    CategoryGrid: ({ category }) =>
      DesignBrowseState.Detail({
        designId,
        returnToCategory: Option.some(category),
      }),
    Detail: (detail) =>
      detail.designId === designId
        ? current
        : DesignBrowseState.Detail({
            designId,
            returnToCategory: detail.returnToCategory,
          }),
  });

const navItems = (route: AppRoute) => [
  {
    key: "home" as const,
    label: "Hacer",
    href: AppRoute.Home.href(),
    active: AppRoute.match(route, {
      Home: () => true,
      Stock: () => false,
      Materials: () => false,
      Designs: () => false,
      Login: () => false,
      NotFound: () => false,
    }),
  },
  {
    key: "stock" as const,
    label: "Stock",
    href: AppRoute.Stock.href(),
    active: AppRoute.match(route, {
      Home: () => false,
      Stock: () => true,
      Materials: () => false,
      Designs: () => false,
      Login: () => false,
      NotFound: () => false,
    }),
  },
  {
    key: "materials" as const,
    label: "Insumos",
    href: AppRoute.Materials.href(),
    active: AppRoute.match(route, {
      Home: () => false,
      Stock: () => false,
      Materials: () => true,
      Designs: () => false,
      Login: () => false,
      NotFound: () => false,
    }),
  },
  {
    key: "designs" as const,
    label: "Modelos",
    href: AppRoute.Designs.href(),
    active: AppRoute.match(route, {
      Home: () => false,
      Stock: () => false,
      Materials: () => false,
      Designs: () => true,
      Login: () => false,
      NotFound: () => false,
    }),
  },
];

const NAV_ICON_RENDERERS = {
  home: makeHomeIcon,
  materials: makeMaterialsIcon,
  designs: makeDesignsIcon,
  stock: makeStockIcon,
} as const;

const renderNavIcon = (
  h: Html.H<AppMessage>,
  key: keyof typeof NAV_ICON_RENDERERS
) => NAV_ICON_RENDERERS[key](h, "h-5 w-5");

const parseMaterialCategory = (value: string): MaterialCategory =>
  (MATERIAL_CATEGORIES as ReadonlyArray<string>).includes(value)
    ? (value as MaterialCategory)
    : "other";

const parseMaterialUnit = (value: string): MaterialUnit =>
  (MATERIAL_UNITS as ReadonlyArray<string>).includes(value)
    ? (value as MaterialUnit)
    : "pcs";

const failBanner = (message: string) =>
  Option.some({ tone: "error" as const, message });

const okBanner = (message: string) =>
  Option.some({ tone: "success" as const, message });

const clearSalesErrorBanner = (model: AppModel) =>
  model.salesLoadError === null ||
  model.sellForm.open ||
  model.finishedStockAdjustForm.open
    ? model.statusBanner
    : model.statusBanner.pipe(
        Option.filter(
          (banner) =>
            banner.tone !== "error" || banner.message !== model.salesLoadError
        )
      );

const resolvePagedOverlay = <T>(
  override: {
    readonly items: ReadonlyArray<T>;
    readonly hasMore: boolean;
  } | null,
  baseItems: ReadonlyArray<T>,
  baseHasMore: boolean,
  hasActiveFilter: boolean
): { readonly items: ReadonlyArray<T>; readonly hasMore: boolean } => {
  if (override) return override;
  if (hasActiveFilter) return { items: [], hasMore: false };
  return { items: baseItems, hasMore: baseHasMore };
};

const hasWorkspaceOverlay = (model: AppModel): boolean =>
  model.salesChannelFilter !== "all" ||
  model.salesMonthFilter !== "" ||
  model.salesPageOverride !== null ||
  model.expensesPageOverride !== null ||
  model.optimisticSuppliers !== null ||
  model.optimisticDesignTypes !== null ||
  model.optimisticDesign !== null;

const resolveWorkspace = (
  queryResult: AsyncResult.AsyncResult<WorkspaceSnapshot, string>,
  model: AppModel
): WorkspaceSnapshot | null => {
  const base = Option.getOrNull(AsyncResult.value(queryResult));
  if (!base || !hasWorkspaceOverlay(model)) return base;

  const hasActiveSalesFilter =
    model.salesChannelFilter !== "all" || model.salesMonthFilter !== "";
  const hasActiveExpenseFilter = model.salesMonthFilter !== "";
  const designs = model.optimisticDesign
    ? [
        model.optimisticDesign,
        ...base.designs.filter(
          (entry) => entry.design.id !== model.optimisticDesign?.design.id
        ),
      ]
    : base.designs;
  const salesView = resolvePagedOverlay(
    model.salesPageOverride
      ? {
          items: model.salesPageOverride.sales,
          hasMore: model.salesPageOverride.hasMore,
        }
      : null,
    base.sales,
    base.salesHasMore,
    hasActiveSalesFilter
  );
  const expensesView = resolvePagedOverlay(
    model.expensesPageOverride
      ? {
          items: model.expensesPageOverride.expenses,
          hasMore: model.expensesPageOverride.hasMore,
        }
      : null,
    base.expenses,
    base.expensesHasMore,
    hasActiveExpenseFilter
  );

  return {
    ...base,
    suppliers: model.optimisticSuppliers ?? base.suppliers,
    customDesignTypes: model.optimisticDesignTypes ?? base.customDesignTypes,
    designs,
    sales: salesView.items,
    salesHasMore: salesView.hasMore,
    expenses: expensesView.items,
    expensesHasMore: expensesView.hasMore,
  };
};

const currentWorkspace = (
  queryResult: AsyncResult.AsyncResult<WorkspaceSnapshot, string>,
  model: AppModel
): WorkspaceSnapshot => resolveWorkspace(queryResult, model) ?? EMPTY_WORKSPACE;

const renderWorkspaceLoadingSkeleton = (
  h: Html.H<AppMessage>,
  route: AppRoute
) => {
  const isHome = AppRoute.match(route, {
    Home: () => true,
    Materials: () => false,
    Designs: () => false,
    Stock: () => false,
    Login: () => false,
    NotFound: () => false,
  });

  return h.section
    .attr("role", "status")
    .attr("aria-live", "polite")
    .attr("aria-busy", "true")
    .class("space-y-5")
    .children(
      h.span.class("sr-only").children("Cargando tu taller..."),
      isHome
        ? h.div
            .class("grid grid-cols-3 gap-3")
            .children(
              h.div.class(
                "h-20 animate-pulse rounded-2xl border border-border bg-surface"
              ),
              h.div.class(
                "h-20 animate-pulse rounded-2xl border border-border bg-surface"
              ),
              h.div.class(
                "h-20 animate-pulse rounded-2xl border border-border bg-surface"
              )
            )
        : h.div.class(
            "h-11 animate-pulse rounded-2xl border border-border bg-surface"
          ),
      h.div
        .class("grid gap-3 sm:grid-cols-2")
        .children(
          h.div.class(
            "h-36 animate-pulse rounded-2xl border border-border bg-surface"
          ),
          h.div.class(
            "h-36 animate-pulse rounded-2xl border border-border bg-surface"
          ),
          h.div.class(
            "h-36 animate-pulse rounded-2xl border border-border bg-surface"
          ),
          h.div.class(
            "h-36 animate-pulse rounded-2xl border border-border bg-surface"
          )
        )
    );
};

const renderWorkspaceErrorView = (
  h: Html.H<AppMessage>,
  message: string,
  waiting: boolean
) =>
  h.section
    .class(
      "mx-auto max-w-md space-y-3 rounded-2xl border border-danger/35 bg-surface p-6 text-center shadow-xs"
    )
    .children(
      h.h1
        .class("text-base font-semibold text-foreground")
        .children("No pudimos cargar los datos de tu taller"),
      h.p.class("text-xs text-muted-foreground").children(message),
      Button(h, {
        props: { disabled: waiting },
        onPress: AppMessage.RequestedLoadWorkspace(),
      })
        .class(
          "inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-60"
        )
        .children(waiting ? "Reintentando..." : "Reintentar")
    );

const renderStaleRefreshBanner = (
  h: Html.H<AppMessage>,
  message: string,
  waiting: boolean
) =>
  h.div
    .attr("role", "alert")
    .class(
      "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3.5 text-sm font-medium text-danger"
    )
    .children(
      h.div
        .class("min-w-0 space-y-0.5")
        .children(
          h.p.children(
            "No pudimos actualizar los datos de tu taller. Reintentá antes de registrar cambios."
          ),
          h.p.class("text-xs font-normal opacity-90").children(message)
        ),
      Button(h, {
        props: { disabled: waiting },
        onPress: AppMessage.RequestedLoadWorkspace(),
      })
        .class(
          "min-h-9 shrink-0 rounded-xl border border-danger/40 bg-surface px-3.5 py-1.5 text-xs font-semibold text-danger hover:bg-danger/5 disabled:opacity-60"
        )
        .children(waiting ? "Reintentando..." : "Reintentar")
    );

const CLEARED_CONFIRMATIONS = {
  confirmingCancelCommissionId: null,
  confirmingVoidSaleId: null,
  confirmingVoidExpenseId: null,
  confirmingDeleteDesignPhoto: null,
} as const;

export const App = Html.component({
  name: "WarehouseApp",
  props: Schema.Struct({ route: AppRoute }),
  model: AppModel,
  message: AppMessage,
  queries: {
    sessionUser: {
      query: SessionUserQuery,
      args: ({ model }) => (model.route._tag === "Login" ? {} : undefined),
    },
    workspace: {
      query: WorkspaceQuery,
      args: ({ model }) =>
        shouldLoadWorkspaceForRoute(model.route) ? {} : undefined,
      onChange: (result) =>
        Option.getOrUndefined(
          result.waiting
            ? Option.none()
            : AsyncResult.match(result, {
                onInitial: () => Option.none(),
                onSuccess: ({ value }) =>
                  Option.some(
                    AppMessage.SyncedWorkspaceQuery({
                      availableSaleMonths: listAvailableSaleMonthsFromRollups(
                        value.salesMonthlyRollups,
                        value.expensesMonthlyRollups,
                        value.materialPurchasesMonthlyRollups
                      ),
                    })
                  ),
                onFailure: () =>
                  Option.isSome(AsyncResult.value(result))
                    ? Option.some(AppMessage.FailedWorkspaceRefresh())
                    : Option.none(),
              })
        ),
    },
  },
}).make({
  init: ($) => {
    const baseModel: AppModel = {
      route: $.props.route,
      darkMode: false,
      busy: false,
      salesPageOverride: null,
      expensesPageOverride: null,
      optimisticSuppliers: null,
      optimisticDesignTypes: null,
      optimisticDesign: null,
      statusBanner: Option.none(),
      buildQuantities: {},
      showMissing: false,
      showHistory: false,
      olderBuilds: [],
      historyEnd: false,
      linkedMaterial: false,
      lowOnly: false,
      batchPlanOpen: false,
      batchTargets: {},
      batchPlanResult: null,
      materialSearch: "",
      materialGroupMode: "category",
      materialGroupOpen: {},
      expandedMaterialActionsId: Option.none(),
      materialForm: EMPTY_MATERIAL_FORM,
      materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
      materialPhotoRequestSeq: 0,
      materialDeleteForm: EMPTY_MATERIAL_DELETE_FORM,
      purchaseForm: EMPTY_PURCHASE_FORM,
      adjustmentForm: EMPTY_ADJUSTMENT_FORM,
      expandedHistoryMaterialId: null,
      expandedPriceHistory: [],
      expandedMovements: [],
      designSearch: "",
      designBrowseState: DesignBrowseState.Shelves(),
      designForm: EMPTY_DESIGN_FORM,
      designEditForm: EMPTY_DESIGN_EDIT_FORM,
      recipeEditor: EMPTY_RECIPE_EDITOR,
      stockTabMode: "in_stock",
      stockSearch: "",
      stockShowZero: false,
      salesChannelFilter: "all",
      salesMonthFilter: "",
      salesLoading: false,
      salesLoadError: null,
      salesRetryAppend: false,
      salesRequestSeq: 0,
      expensesLoading: false,
      expensesLoadError: null,
      expensesRetryAppend: false,
      expensesRequestSeq: 0,
      sellForm: EMPTY_SELL_FORM,
      finishedStockAdjustForm: EMPTY_FINISHED_STOCK_ADJUST_FORM,
      localTransferForm: EMPTY_LOCAL_TRANSFER_FORM,
      commissionForm: EMPTY_COMMISSION_FORM,
      expenseForm: EMPTY_EXPENSE_FORM,
      confirmingCancelCommissionId: null,
      confirmingVoidSaleId: null,
      confirmingVoidExpenseId: null,
      confirmingDeleteDesignPhoto: null,
    };

    return baseModel;
  },

  update: {
    ChangedRoute: ($, { route }) =>
      $.evolve({
        route,
        linkedMaterial: route._tag === "Materials" && $.model.linkedMaterial,
        expandedMaterialActionsId:
          $.model.linkedMaterial && route._tag !== "Materials"
            ? Option.none()
            : $.model.expandedMaterialActionsId,
        batchPlanOpen: route._tag === "Materials" && $.model.batchPlanOpen,
        confirmingCancelCommissionId: null,
        confirmingVoidSaleId: null,
        confirmingVoidExpenseId: null,
        confirmingDeleteDesignPhoto: null,
      }),

    ToggledTheme: ($, { darkMode }) => $.evolve({ darkMode }),

    DismissedBanner: ($) => $.evolve({ statusBanner: Option.none() }),

    RequestedLoadWorkspace: ($) =>
      $.run(RefreshWorkspaceCommand.make({}).pipe(Command.asNoop)),

    SyncedWorkspaceQuery: ($, { availableSaleMonths }) => {
      const ws = currentWorkspace($.queries.workspace, $.model);
      const refreshed = {
        olderBuilds: [],
        historyEnd: false,
        batchPlanResult: null,
      };
      const currentMonthKey = toArgentinaMonthKey(ws.serverNowIso);
      const reconciledTransferForm = reconcileLocalTransferForm(
        $.model.localTransferForm,
        ws.designs
      );
      const transferChanged =
        reconciledTransferForm !== $.model.localTransferForm;
      const reconciledMonth = reconcileSalesMonthFilter(
        $.model.salesMonthFilter,
        currentMonthKey,
        availableSaleMonths
      );
      const activeMonth = reconciledMonth || null;
      const activeChannel =
        $.model.salesChannelFilter === "all"
          ? null
          : $.model.salesChannelFilter;

      if (activeMonth !== null) {
        const nextSalesSeq = $.model.salesRequestSeq + 1;
        const nextExpensesSeq = $.model.expensesRequestSeq + 1;
        return $.evolve({
          ...refreshed,
          salesMonthFilter: reconciledMonth,
          salesPageOverride: null,
          salesLoading: true,
          salesLoadError: null,
          statusBanner: clearSalesErrorBanner($.model),
          salesRetryAppend: false,
          salesRequestSeq: nextSalesSeq,
          expensesPageOverride: null,
          expensesLoading: true,
          expensesLoadError: null,
          expensesRetryAppend: false,
          expensesRequestSeq: nextExpensesSeq,
          localTransferForm: reconciledTransferForm,
          optimisticSuppliers: null,
          optimisticDesignTypes: null,
          optimisticDesign: null,
        }).run(
          LoadSalesCommand.make({
            requestSeq: nextSalesSeq,
            monthKey: activeMonth,
            channel: activeChannel,
            limit: 50,
            cursorSoldAt: null,
            cursorId: null,
            append: false,
          }).pipe(Command.map(mapSalesPage)),
          LoadExpensesCommand.make({
            requestSeq: nextExpensesSeq,
            monthKey: activeMonth,
            limit: 50,
            cursorIncurredAt: null,
            cursorId: null,
            append: false,
          }).pipe(Command.map(mapExpensesPage))
        );
      }

      if (activeChannel !== null) {
        const nextSalesSeq = $.model.salesRequestSeq + 1;
        return $.evolve({
          ...refreshed,
          salesMonthFilter: reconciledMonth,
          salesPageOverride: null,
          salesLoading: true,
          salesLoadError: null,
          statusBanner: clearSalesErrorBanner($.model),
          salesRetryAppend: false,
          salesRequestSeq: nextSalesSeq,
          expensesPageOverride: null,
          expensesLoading: false,
          expensesLoadError: null,
          expensesRetryAppend: false,
          expensesRequestSeq: $.model.expensesRequestSeq + 1,
          localTransferForm: reconciledTransferForm,
          optimisticSuppliers: null,
          optimisticDesignTypes: null,
          optimisticDesign: null,
        }).run(
          LoadSalesCommand.make({
            requestSeq: nextSalesSeq,
            monthKey: null,
            channel: activeChannel,
            limit: 50,
            cursorSoldAt: null,
            cursorId: null,
            append: false,
          }).pipe(Command.map(mapSalesPage))
        );
      }

      if (needsWorkspaceSyncReset($.model, transferChanged)) {
        return $.evolve({
          ...refreshed,
          salesMonthFilter: "",
          salesPageOverride: null,
          salesLoading: false,
          salesLoadError: null,
          statusBanner: clearSalesErrorBanner($.model),
          salesRetryAppend: false,
          salesRequestSeq: $.model.salesRequestSeq + 1,
          expensesPageOverride: null,
          expensesLoading: false,
          expensesLoadError: null,
          expensesRetryAppend: false,
          expensesRequestSeq: $.model.expensesRequestSeq + 1,
          localTransferForm: reconciledTransferForm,
          optimisticSuppliers: null,
          optimisticDesignTypes: null,
          optimisticDesign: null,
        });
      }

      return $.model.olderBuilds.length ||
        $.model.historyEnd ||
        $.model.batchPlanResult
        ? $.evolve(refreshed)
        : $.model;
    },

    FailedWorkspaceRefresh: ($) =>
      $.evolve({
        statusBanner: $.model.statusBanner.pipe(
          Option.filter((banner) => banner.tone === "error")
        ),
        salesLoading: false,
        salesLoadError: $.model.salesLoading
          ? "No se pudieron cargar las ventas filtradas. Reintentá luego de actualizar."
          : $.model.salesLoadError,
        salesRequestSeq: $.model.salesRequestSeq + 1,
        expensesLoading: false,
        expensesLoadError: $.model.expensesLoading
          ? "No se pudieron cargar los gastos del período. Reintentá luego de actualizar."
          : $.model.expensesLoadError,
        expensesRequestSeq: $.model.expensesRequestSeq + 1,
      }),

    UpdatedBuildQty: ($, { designId, value }) =>
      $.evolve({
        buildQuantities: { ...$.model.buildQuantities, [designId]: value },
      }),

    SteppedBuildQty: ($, { designId, delta }) => {
      const forecast = currentWorkspace(
        $.queries.workspace,
        $.model
      ).forecasts.find((f) => f.designId === designId);
      const maxAllowed = forecast ? Math.max(1, forecast.canBuild) : 999;
      const currentRaw = Number($.model.buildQuantities[designId] ?? "1");
      const current =
        Number.isFinite(currentRaw) && currentRaw >= 1
          ? Math.floor(currentRaw)
          : 1;
      const next = Math.min(maxAllowed, Math.max(1, current + delta));
      return $.evolve({
        buildQuantities: {
          ...$.model.buildQuantities,
          [designId]: String(next),
        },
      });
    },

    RequestedLogBuild: ($, { designId, quantityBuilt }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            busy: true,
            statusBanner: Option.none(),
            ...CLEARED_CONFIRMATIONS,
          }).run(
            LogBuildCommand.make({
              designId,
              quantityBuilt,
              notes: "",
            }).pipe(Command.map((res) => mapMutation(res)))
          ),

    RequestedVoidBuild: ($, { buildId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            busy: true,
            statusBanner: Option.none(),
            ...CLEARED_CONFIRMATIONS,
          }).run(
            VoidBuildCommand.make({ buildId }).pipe(
              Command.map((res) => mapMutation(res))
            )
          ),

    SelectedForecasts: ($, { missing }) => $.evolve({ showMissing: missing }),
    RequestedOlderBuilds: ($, { builtAt, id }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            busy: true,
            ...CLEARED_CONFIRMATIONS,
          }).run(
            OlderBuildsCommand.make({ builtAt, id }).pipe(
              Command.map((rows) =>
                AppMessage.ReceivedOlderBuilds({ cursorId: id, rows })
              )
            )
          ),
    ReceivedOlderBuilds: ($, { cursorId, rows }) => {
      const last =
        $.model.olderBuilds.at(-1) ??
        currentWorkspace($.queries.workspace, $.model).recentBuilds.at(-1);
      if (last?.id !== cursorId) return $.evolve({ busy: false });
      return rows === null
        ? $.evolve({
            busy: false,
            statusBanner: failBanner(COPY_ERRORS.historyLoadFailed),
          })
        : $.evolve({
            busy: false,
            olderBuilds: [...$.model.olderBuilds, ...rows],
            historyEnd: rows.length < 30,
          });
    },
    ToggledBuildHistory: ($) => $.evolve({ showHistory: !$.model.showHistory }),
    SetLowOnly: ($, { low }) =>
      $.evolve({ lowOnly: low, materialGroupOpen: {} }),
    OpenedSupplies: ($, { view, materialId }) => {
      const route = AppRoute.Materials();
      return $.evolve({
        linkedMaterial: view === "material",
        batchPlanOpen: view === "planner",
        lowOnly: view === "low",
        materialSearch: "",
        materialGroupOpen: {},
        expandedMaterialActionsId: Option.fromNullishOr(materialId),
      }).run(
        Router.push(AppRoute, route).pipe(
          Command.map(() => AppMessage.ChangedRoute({ route }))
        )
      );
    },
    LinkedDesign: ($, { designId }) => {
      const route = AppRoute.Designs();
      return $.evolve({
        designBrowseState: DesignBrowseState.Detail({
          designId,
          returnToCategory: Option.none(),
        }),
      }).run(
        Router.push(AppRoute, route).pipe(
          Command.map(() => AppMessage.ChangedRoute({ route }))
        )
      );
    },
    ToggledBatchPlanner: ($) =>
      $.evolve({ batchPlanOpen: !$.model.batchPlanOpen }),

    UpdatedBatchTarget: ($, { designId, value }) =>
      $.evolve({
        batchPlanResult: null,
        batchTargets: { ...$.model.batchTargets, [designId]: value },
      }),

    RequestedComputeBatchPlan: ($) => {
      const targets = Object.entries($.model.batchTargets)
        .map(([designId, raw]) => ({
          designId,
          desiredQty: Math.floor(Number(raw)),
        }))
        .filter((t) => Number.isFinite(t.desiredQty) && t.desiredQty > 0);
      if (targets.length === 0) {
        return $.evolve({
          statusBanner: failBanner(
            "Escribí al menos 1 pieza arriba para armar la lista de compras."
          ),
        });
      }
      return $.evolve({
        busy: true,
        ...CLEARED_CONFIRMATIONS,
      }).run(
        ComputeBatchPlanCommand.make({ targets }).pipe(
          Command.map(mapBatchPlan)
        )
      );
    },

    CompletedBatchPlan: ($, { ok, plan, error }) =>
      ok && plan
        ? $.evolve({ busy: false, batchPlanResult: plan })
        : $.evolve({
            busy: false,
            statusBanner: Option.match(error, {
              onNone: () => failBanner(COPY_ERRORS.batchPlanFailed),
              onSome: failBanner,
            }),
          }),

    UpdatedMaterialSearch: ($, { value }) =>
      $.evolve({ materialSearch: value }),

    SetMaterialGroupMode: ($, { mode }) =>
      $.evolve({ materialGroupMode: mode }),

    ToggledMaterialGroup: ($, { key, currentlyOpen }) =>
      $.evolve({
        materialGroupOpen: {
          ...$.model.materialGroupOpen,
          [key]: !currentlyOpen,
        },
      }),

    ToggledMaterialActions: ($, { materialId }) => {
      const isClosing =
        Option.isSome($.model.expandedMaterialActionsId) &&
        $.model.expandedMaterialActionsId.value === materialId;
      if (isClosing) {
        return $.evolve({
          linkedMaterial: false,
          expandedMaterialActionsId: Option.none(),
          materialDeleteForm:
            $.model.materialDeleteForm.materialId === materialId
              ? EMPTY_MATERIAL_DELETE_FORM
              : $.model.materialDeleteForm,
          purchaseForm:
            $.model.purchaseForm.materialId === materialId
              ? EMPTY_PURCHASE_FORM
              : $.model.purchaseForm,
          adjustmentForm:
            $.model.adjustmentForm.materialId === materialId
              ? EMPTY_ADJUSTMENT_FORM
              : $.model.adjustmentForm,
          materialEditForm:
            $.model.materialEditForm.materialId === materialId
              ? EMPTY_MATERIAL_EDIT_FORM
              : $.model.materialEditForm,
          materialForm:
            $.model.materialForm.anchorMaterialId === materialId
              ? EMPTY_MATERIAL_FORM
              : $.model.materialForm,
          expandedHistoryMaterialId:
            $.model.expandedHistoryMaterialId === materialId
              ? null
              : $.model.expandedHistoryMaterialId,
        });
      }
      return $.evolve({
        expandedMaterialActionsId: Option.some(materialId),
        materialDeleteForm: EMPTY_MATERIAL_DELETE_FORM,
        purchaseForm: EMPTY_PURCHASE_FORM,
        adjustmentForm: EMPTY_ADJUSTMENT_FORM,
        materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
        materialForm:
          $.model.materialForm.anchorMaterialId === null
            ? $.model.materialForm
            : EMPTY_MATERIAL_FORM,
      });
    },

    ToggledNewMaterialForm: ($) => {
      const isTopOpen =
        $.model.materialForm.open &&
        $.model.materialForm.anchorMaterialId === null;
      return $.evolve({
        materialForm: {
          ...EMPTY_MATERIAL_FORM,
          open: !isTopOpen,
        },
        materialEditForm: isTopOpen
          ? $.model.materialEditForm
          : EMPTY_MATERIAL_EDIT_FORM,
        materialDeleteForm: EMPTY_MATERIAL_DELETE_FORM,
      });
    },

    DuplicatedMaterial: ($, { materialId }) => {
      if (
        $.model.materialForm.open &&
        $.model.materialForm.anchorMaterialId === materialId
      ) {
        return $.evolve({ materialForm: EMPTY_MATERIAL_FORM });
      }
      const found = currentWorkspace(
        $.queries.workspace,
        $.model
      ).materials.find((m) => m.id === materialId);
      if (!found) return $.model;
      return $.evolve({
        expandedMaterialActionsId: Option.some(found.id),
        materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
        materialDeleteForm: EMPTY_MATERIAL_DELETE_FORM,
        purchaseForm: EMPTY_PURCHASE_FORM,
        adjustmentForm: EMPTY_ADJUSTMENT_FORM,
        materialForm: {
          open: true,
          anchorMaterialId: found.id,
          name: `${found.name} (copia)`,
          category: found.category,
          supplierName: matchCanonicalSupplier(
            found.supplierName,
            currentWorkspace($.queries.workspace, $.model).suppliers
          ),
          customSupplierName: "",
          savingCustomSupplier: false,
          supplierCode: found.supplierCode,
          unit: found.unit,
          stockQty: formatInputQty(found.stockQtyMillis),
          lowStockThreshold: formatInputQty(found.lowStockThresholdMillis),
          costInputMode: "unit",
          packTotalCost: "",
          unitCost: formatInputMoney(found.currentUnitCostMicros),
          notes: found.notes,
          photo: null,
          copyPhotoFromMaterialId: found.photoUrl ? found.id : null,
          copyPhotoPreviewUrl: found.photoUrl,
          preparingPhoto: false,
          activePhotoRequestId: null,
        },
      });
    },

    SetMaterialCostMode: ($, { mode }) =>
      $.evolve({
        materialForm: { ...$.model.materialForm, costInputMode: mode },
      }),

    UpdatedNewMaterialField: ($, { field, value }) => {
      const prev = $.model.materialForm;
      let next = prev;
      if (field === "name") next = { ...prev, name: value };
      else if (field === "category")
        next = { ...prev, category: parseMaterialCategory(value) };
      else if (field === "supplierName")
        next = {
          ...prev,
          supplierName: value,
          customSupplierName:
            value === CUSTOM_SUPPLIER_VALUE ? prev.customSupplierName : "",
        };
      else if (field === "customSupplierName")
        next = { ...prev, customSupplierName: value };
      else if (field === "supplierCode")
        next = { ...prev, supplierCode: value };
      else if (field === "unit")
        next = { ...prev, unit: parseMaterialUnit(value) };
      else if (field === "stockQty") next = { ...prev, stockQty: value };
      else if (field === "lowStockThreshold")
        next = { ...prev, lowStockThreshold: value };
      else if (field === "packTotalCost")
        next = { ...prev, packTotalCost: value };
      else if (field === "unitCost") next = { ...prev, unitCost: value };
      else if (field === "notes") next = { ...prev, notes: value };
      return $.evolve({ materialForm: next });
    },

    PickedNewMaterialPhoto: ($, { file }) => {
      if (!$.model.materialForm.open) return $.model;
      const requestId = $.model.materialPhotoRequestSeq + 1;
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        materialPhotoRequestSeq: requestId,
        materialForm: {
          ...$.model.materialForm,
          preparingPhoto: true,
          activePhotoRequestId: requestId,
        },
        statusBanner: Option.none(),
      }).run(
        PreparePhotoFileCommand.make({ file }).pipe(
          Command.map((res) =>
            res.ok
              ? AppMessage.CompletedPrepareNewMaterialPhoto({
                  ok: true,
                  requestId,
                  fileName: res.fileName,
                  mimeType: res.mimeType,
                  dataUrl: res.dataUrl,
                  error: Option.none(),
                })
              : AppMessage.CompletedPrepareNewMaterialPhoto({
                  ok: false,
                  requestId,
                  fileName: "",
                  mimeType: "",
                  dataUrl: "",
                  error: Option.some(res.message),
                })
          )
        )
      );
    },

    RejectedMaterialPhoto: ($, { reason }) =>
      $.evolve({ statusBanner: failBanner(rejectPhotoMessage(reason)) }),

    CompletedPrepareNewMaterialPhoto: (
      $,
      { ok, requestId, fileName, mimeType, dataUrl, error }
    ) => {
      if (
        !$.model.materialForm.open ||
        $.model.materialForm.activePhotoRequestId !== requestId
      ) {
        return $.model;
      }
      if (!ok) {
        return $.evolve({
          ...CLEARED_CONFIRMATIONS,
          materialForm: {
            ...$.model.materialForm,
            preparingPhoto: false,
            activePhotoRequestId: null,
          },
          statusBanner: Option.match(error, {
            onNone: () =>
              failBanner("No pudimos leer esa foto. Probá con JPG o PNG."),
            onSome: failBanner,
          }),
        });
      }
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        materialForm: {
          ...$.model.materialForm,
          preparingPhoto: false,
          activePhotoRequestId: null,
          copyPhotoFromMaterialId: null,
          copyPhotoPreviewUrl: null,
          photo: {
            id: `mat-draft-${fileName}`,
            fileName,
            mimeType,
            dataUrl: normalizePhotoDataUrl(mimeType, dataUrl),
          },
        },
      });
    },

    RemovedNewMaterialPhoto: ($) =>
      $.evolve({
        materialForm: {
          ...$.model.materialForm,
          photo: null,
          copyPhotoFromMaterialId: null,
          copyPhotoPreviewUrl: null,
          preparingPhoto: false,
          activePhotoRequestId: null,
        },
      }),

    SubmittedNewSupplier: ($) => {
      const rawName = $.model.materialForm.customSupplierName.trim();
      if (rawName.length === 0) {
        return $.evolve({
          statusBanner: failBanner("Escribí el nombre del nuevo local."),
        });
      }
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        materialForm: { ...$.model.materialForm, savingCustomSupplier: true },
        statusBanner: Option.none(),
      }).run(
        AddSupplierCommand.make({ name: rawName }).pipe(
          Command.map(mapAddSupplier)
        )
      );
    },

    CompletedAddSupplier: ($, { ok, name, suppliers, message }) => {
      if (!ok) {
        return $.evolve({
          ...CLEARED_CONFIRMATIONS,
          materialForm: {
            ...$.model.materialForm,
            savingCustomSupplier: false,
          },
          statusBanner: failBanner(message),
        });
      }
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        optimisticSuppliers: [...suppliers],
        materialForm: {
          ...$.model.materialForm,
          supplierName: name,
          customSupplierName: "",
          savingCustomSupplier: false,
        },
        statusBanner: okBanner(message),
      });
    },

    RequestedConfirmDeleteMaterial: ($, { materialId }) =>
      $.evolve({
        expandedMaterialActionsId: Option.some(materialId),
        materialDeleteForm:
          $.model.materialDeleteForm.materialId === materialId
            ? EMPTY_MATERIAL_DELETE_FORM
            : { ...EMPTY_MATERIAL_DELETE_FORM, materialId },
        purchaseForm: EMPTY_PURCHASE_FORM,
        adjustmentForm: EMPTY_ADJUSTMENT_FORM,
        materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
        materialForm:
          $.model.materialForm.anchorMaterialId === null
            ? $.model.materialForm
            : EMPTY_MATERIAL_FORM,
      }),

    CancelledDeleteMaterial: ($) =>
      $.evolve({ materialDeleteForm: EMPTY_MATERIAL_DELETE_FORM }),

    ToggledDeleteReplacementPicker: ($, { open }) =>
      $.evolve({
        materialDeleteForm: {
          ...$.model.materialDeleteForm,
          replacementPickerOpen: open,
        },
      }),

    PickedDeleteReplacementMaterial: ($, { materialId }) => {
      const prev = $.model.materialDeleteForm;
      const nextId = Option.getOrElse(materialId, () => "");
      return $.evolve({
        statusBanner: Option.isSome(materialId)
          ? Option.none()
          : $.model.statusBanner,
        materialDeleteForm: {
          ...prev,
          replacementMaterialId: nextId,
          designQuantities:
            nextId === prev.replacementMaterialId ? prev.designQuantities : {},
        },
      });
    },

    UpdatedDeleteReplacementQuery: ($, { query, clearSelection }) => {
      const prev = $.model.materialDeleteForm;
      const candidates = currentWorkspace(
        $.queries.workspace,
        $.model
      ).materials.filter((m) => m.id !== prev.materialId);
      const updated = resolveMaterialQueryUpdate(
        prev.replacementMaterialId,
        query,
        clearSelection,
        candidates
      );
      return $.evolve({
        materialDeleteForm: {
          ...prev,
          replacementMaterialId: updated.addMaterialId,
          replacementMaterialQuery: updated.addMaterialQuery,
          designQuantities:
            updated.addMaterialId === prev.replacementMaterialId
              ? prev.designQuantities
              : {},
        },
      });
    },

    UpdatedDeleteReplacementDesignQty: ($, { designId, value }) =>
      $.evolve({
        materialDeleteForm: {
          ...$.model.materialDeleteForm,
          designQuantities: {
            ...$.model.materialDeleteForm.designQuantities,
            [designId]: value,
          },
        },
      }),

    ConfirmedDeleteMaterial: ($, { materialId }) =>
      $.evolve({
        busy: true,
        ...CLEARED_CONFIRMATIONS,
        materialDeleteForm: {
          ...$.model.materialDeleteForm,
          materialId,
        },
        statusBanner: Option.none(),
      }).run(
        DeleteMaterialCommand.make({ materialId }).pipe(
          Command.map((res) => mapMutation(res, "deleteMaterial"))
        )
      ),

    ConfirmedReplaceAndDeleteMaterial: ($) => {
      const f = $.model.materialDeleteForm;
      const ws = currentWorkspace($.queries.workspace, $.model);
      const source = ws.materials.find((m) => m.id === f.materialId);
      if (!source) {
        return $.evolve({
          statusBanner: failBanner("No encontramos el insumo para eliminar."),
        });
      }
      const replacement = ws.materials.find(
        (m) => m.id === f.replacementMaterialId && m.id !== source.id
      );
      if (!replacement) {
        return $.evolve({
          statusBanner: failBanner(
            "Elegí un insumo de la lista para reemplazarlo."
          ),
        });
      }
      const usedBy = ws.designs.filter((entry) =>
        entry.recipe.some((line) => line.materialId === source.id)
      );
      const designQuantities: Array<{
        readonly designId: string;
        readonly qtyPerUnitMillis: number;
      }> = [];
      if (source.unit !== replacement.unit) {
        for (const entry of usedBy) {
          const qtyOpt = toQtyMillisChecked(
            f.designQuantities[entry.design.id] ?? ""
          );
          if (Option.isNone(qtyOpt)) {
            return $.evolve({
              statusBanner: failBanner(
                `Indicá una cantidad válida de «${replacement.name}» para «${entry.design.name}».`
              ),
            });
          }
          designQuantities.push({
            designId: entry.design.id,
            qtyPerUnitMillis: qtyOpt.value,
          });
        }
      }
      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        ReplaceAndDeleteMaterialCommand.make({
          materialId: source.id,
          replacementMaterialId: replacement.id,
          ...(source.unit === replacement.unit ? {} : { designQuantities }),
        }).pipe(Command.map((res) => mapMutation(res, "deleteMaterial")))
      );
    },

    SubmittedNewMaterial: ($) => {
      const f = $.model.materialForm;
      if (f.preparingPhoto || f.savingCustomSupplier) {
        return $.evolve({
          statusBanner: failBanner(
            f.preparingPhoto
              ? COPY_ERRORS.waitingForPhoto
              : COPY_ERRORS.waitingForSupplier
          ),
        });
      }
      const resolvedSupplier =
        f.supplierName === CUSTOM_SUPPLIER_VALUE
          ? f.customSupplierName.trim()
          : f.supplierName.trim();
      if (f.name.trim().length === 0 || resolvedSupplier.length === 0) {
        return $.evolve({
          statusBanner: failBanner(
            "Escribí qué insumo es y elegí o escribí en qué local lo comprás."
          ),
        });
      }

      const rawStock = f.stockQty.trim() === "" ? "0" : f.stockQty;
      const rawThreshold =
        f.lowStockThreshold.trim() === "" ? "0" : f.lowStockThreshold;
      const stockOpt = toNonNegQtyMillisChecked(rawStock);
      const thresholdOpt = toNonNegQtyMillisChecked(rawThreshold);
      const costOpt = computeMaterialUnitCostMicros(f);

      if (Option.isNone(stockOpt) || Option.isNone(thresholdOpt)) {
        return $.evolve({
          statusBanner: failBanner(
            "El stock y el aviso de stock bajo tienen que ser 0 o más."
          ),
        });
      }
      if (Option.isNone(costOpt)) {
        return $.evolve({
          statusBanner: failBanner(
            f.costInputMode === "total"
              ? "Ingresá cuánto tenés ahora para que podamos calcular el costo por unidad."
              : "Ingresá un precio válido (0 o más)."
          ),
        });
      }

      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        CreateMaterialCommand.make({
          name: f.name.trim(),
          category: f.category,
          supplierName: resolvedSupplier,
          supplierCode: f.supplierCode.trim(),
          unit: f.unit,
          stockQtyMillis: stockOpt.value,
          lowStockThresholdMillis: thresholdOpt.value,
          currentUnitCostMicros: costOpt.value,
          notes: f.notes.trim(),
          photo: f.photo
            ? { mimeType: f.photo.mimeType, dataBase64: f.photo.dataUrl }
            : null,
          copyPhotoFromMaterialId: f.photo ? null : f.copyPhotoFromMaterialId,
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    OpenedMaterialEditor: ($, { materialId }) => {
      const found = currentWorkspace(
        $.queries.workspace,
        $.model
      ).materials.find((m) => m.id === materialId);
      if (!found) return $.model;
      return $.evolve({
        expandedMaterialActionsId: Option.some(found.id),
        materialDeleteForm: EMPTY_MATERIAL_DELETE_FORM,
        purchaseForm: EMPTY_PURCHASE_FORM,
        adjustmentForm: EMPTY_ADJUSTMENT_FORM,
        materialForm:
          $.model.materialForm.anchorMaterialId === null
            ? $.model.materialForm
            : EMPTY_MATERIAL_FORM,
        materialEditForm: {
          materialId: found.id,
          name: found.name,
          category: found.category,
          supplierName: matchCanonicalSupplier(
            found.supplierName,
            currentWorkspace($.queries.workspace, $.model).suppliers
          ),
          customSupplierName: "",
          supplierCode: found.supplierCode,
          unit: found.unit,
          lowStockThreshold: formatInputQty(found.lowStockThresholdMillis),
          unitCost: formatInputMoney(found.currentUnitCostMicros),
          notes: found.notes,
          existingPhotoUrl: found.photoUrl,
          removeExistingPhoto: false,
          newPhoto: null,
          preparingPhoto: false,
          activePhotoRequestId: null,
        },
      });
    },

    ClosedMaterialEditor: ($) =>
      $.evolve({ materialEditForm: EMPTY_MATERIAL_EDIT_FORM }),

    UpdatedEditMaterialField: ($, { field, value }) => {
      const prev = $.model.materialEditForm;
      let next = prev;
      if (field === "name") next = { ...prev, name: value };
      else if (field === "category")
        next = { ...prev, category: parseMaterialCategory(value) };
      else if (field === "supplierName")
        next = {
          ...prev,
          supplierName: value,
          customSupplierName:
            value === CUSTOM_SUPPLIER_VALUE ? prev.customSupplierName : "",
        };
      else if (field === "customSupplierName")
        next = { ...prev, customSupplierName: value };
      else if (field === "supplierCode")
        next = { ...prev, supplierCode: value };
      else if (field === "unit")
        next = { ...prev, unit: parseMaterialUnit(value) };
      else if (field === "lowStockThreshold")
        next = { ...prev, lowStockThreshold: value };
      else if (field === "unitCost") next = { ...prev, unitCost: value };
      else if (field === "notes") next = { ...prev, notes: value };
      return $.evolve({ materialEditForm: next });
    },

    PickedEditMaterialPhoto: ($, { file }) => {
      const targetMaterialId = $.model.materialEditForm.materialId;
      if (targetMaterialId === null) return $.model;
      const requestId = $.model.materialPhotoRequestSeq + 1;
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        materialPhotoRequestSeq: requestId,
        materialEditForm: {
          ...$.model.materialEditForm,
          preparingPhoto: true,
          activePhotoRequestId: requestId,
        },
        statusBanner: Option.none(),
      }).run(
        PreparePhotoFileCommand.make({ file }).pipe(
          Command.map((res) =>
            res.ok
              ? AppMessage.CompletedPrepareEditMaterialPhoto({
                  ok: true,
                  requestId,
                  materialId: targetMaterialId,
                  fileName: res.fileName,
                  mimeType: res.mimeType,
                  dataUrl: res.dataUrl,
                  error: Option.none(),
                })
              : AppMessage.CompletedPrepareEditMaterialPhoto({
                  ok: false,
                  requestId,
                  materialId: targetMaterialId,
                  fileName: "",
                  mimeType: "",
                  dataUrl: "",
                  error: Option.some(res.message),
                })
          )
        )
      );
    },

    CompletedPrepareEditMaterialPhoto: (
      $,
      { ok, requestId, materialId, fileName, mimeType, dataUrl, error }
    ) => {
      if (
        $.model.materialEditForm.materialId !== materialId ||
        $.model.materialEditForm.activePhotoRequestId !== requestId
      ) {
        return $.model;
      }
      if (!ok) {
        return $.evolve({
          ...CLEARED_CONFIRMATIONS,
          materialEditForm: {
            ...$.model.materialEditForm,
            preparingPhoto: false,
            activePhotoRequestId: null,
          },
          statusBanner: Option.match(error, {
            onNone: () =>
              failBanner("No pudimos leer esa foto. Probá con JPG o PNG."),
            onSome: failBanner,
          }),
        });
      }
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        materialEditForm: {
          ...$.model.materialEditForm,
          preparingPhoto: false,
          activePhotoRequestId: null,
          removeExistingPhoto: false,
          newPhoto: {
            id: `mat-edit-${fileName}`,
            fileName,
            mimeType,
            dataUrl: normalizePhotoDataUrl(mimeType, dataUrl),
          },
        },
      });
    },

    RemovedEditMaterialPhoto: ($) =>
      $.evolve({
        materialEditForm: {
          ...$.model.materialEditForm,
          newPhoto: null,
          removeExistingPhoto: true,
          preparingPhoto: false,
          activePhotoRequestId: null,
        },
      }),

    SubmittedEditMaterial: ($) => {
      const f = $.model.materialEditForm;
      if (!f.materialId) return $.model;
      if (f.preparingPhoto) {
        return $.evolve({
          statusBanner: failBanner(COPY_ERRORS.waitingForPhoto),
        });
      }
      const resolvedSupplier =
        f.supplierName === CUSTOM_SUPPLIER_VALUE
          ? f.customSupplierName.trim()
          : f.supplierName.trim();
      if (f.name.trim().length === 0 || resolvedSupplier.length === 0) {
        return $.evolve({
          statusBanner: failBanner(
            "Escribí qué insumo es y elegí o escribí en qué local lo comprás."
          ),
        });
      }
      const rawThreshold =
        f.lowStockThreshold.trim() === "" ? "0" : f.lowStockThreshold;
      const rawCost = f.unitCost.trim() === "" ? "0" : f.unitCost;
      const thresholdOpt = toNonNegQtyMillisChecked(rawThreshold);
      const costOpt = toCostMicrosChecked(rawCost);
      if (Option.isNone(thresholdOpt)) {
        return $.evolve({
          statusBanner: failBanner(
            "El aviso de stock bajo tiene que ser 0 o más."
          ),
        });
      }
      if (Option.isNone(costOpt)) {
        return $.evolve({
          statusBanner: failBanner("Ingresá un precio válido (0 o más)."),
        });
      }
      let photoMode: "keep" | "remove" | "replace" = "keep";
      if (f.newPhoto !== null) {
        photoMode = "replace";
      } else if (f.removeExistingPhoto) {
        photoMode = "remove";
      }

      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        UpdateMaterialCommand.make({
          materialId: f.materialId,
          name: f.name.trim(),
          category: f.category,
          supplierName: resolvedSupplier,
          supplierCode: f.supplierCode.trim(),
          unit: f.unit,
          lowStockThresholdMillis: thresholdOpt.value,
          currentUnitCostMicros: costOpt.value,
          notes: f.notes.trim(),
          photoMode,
          photo: f.newPhoto
            ? { mimeType: f.newPhoto.mimeType, dataBase64: f.newPhoto.dataUrl }
            : null,
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    OpenedPurchaseForm: ($, { materialId, supplierName }) =>
      $.evolve({
        expandedMaterialActionsId: Option.some(materialId),
        materialDeleteForm: EMPTY_MATERIAL_DELETE_FORM,
        purchaseForm: {
          ...EMPTY_PURCHASE_FORM,
          materialId,
          supplierName,
        },
        adjustmentForm: EMPTY_ADJUSTMENT_FORM,
        materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
        materialForm:
          $.model.materialForm.anchorMaterialId === null
            ? $.model.materialForm
            : EMPTY_MATERIAL_FORM,
      }),

    ClosedPurchaseForm: ($) => $.evolve({ purchaseForm: EMPTY_PURCHASE_FORM }),

    UpdatedPurchaseField: ($, { field, value }) => {
      const prev = $.model.purchaseForm;
      let next = prev;
      if (field === "quantity") next = { ...prev, quantity: value };
      else if (field === "totalCost") next = { ...prev, totalCost: value };
      else if (field === "supplierName")
        next = { ...prev, supplierName: value };
      else if (field === "notes") next = { ...prev, notes: value };
      return $.evolve({ purchaseForm: next });
    },

    SubmittedPurchase: ($) => {
      const f = $.model.purchaseForm;
      if (!f.materialId) return $.model;
      const qtyOpt = toQtyMillisChecked(f.quantity);
      const costOpt = toCostMicrosChecked(f.totalCost);
      if (Option.isNone(qtyOpt) || Option.isNone(costOpt)) {
        return $.evolve({
          statusBanner: failBanner(
            "Ingresá cuánto compraste y el total que pagaste."
          ),
        });
      }
      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        RecordPurchaseCommand.make({
          materialId: f.materialId,
          quantityMillis: qtyOpt.value,
          totalCostMicros: costOpt.value,
          supplierName: f.supplierName.trim(),
          notes: f.notes.trim(),
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    OpenedAdjustmentForm: ($, { materialId }) =>
      $.evolve({
        expandedMaterialActionsId: Option.some(materialId),
        materialDeleteForm: EMPTY_MATERIAL_DELETE_FORM,
        adjustmentForm: { ...EMPTY_ADJUSTMENT_FORM, materialId },
        purchaseForm: EMPTY_PURCHASE_FORM,
        materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
        materialForm:
          $.model.materialForm.anchorMaterialId === null
            ? $.model.materialForm
            : EMPTY_MATERIAL_FORM,
      }),

    ClosedAdjustmentForm: ($) =>
      $.evolve({ adjustmentForm: EMPTY_ADJUSTMENT_FORM }),

    SetAdjustmentDirection: ($, { direction }) =>
      $.evolve({
        adjustmentForm: { ...$.model.adjustmentForm, direction },
      }),

    UpdatedAdjustmentField: ($, { field, value }) => {
      const prev = $.model.adjustmentForm;
      let next = prev;
      if (field === "amount") next = { ...prev, amount: value };
      else if (field === "notes") next = { ...prev, notes: value };
      return $.evolve({ adjustmentForm: next });
    },

    SubmittedAdjustment: ($) => {
      const f = $.model.adjustmentForm;
      if (!f.materialId) return $.model;
      const amountOpt = parsePositiveDecimal(f.amount);
      if (Option.isNone(amountOpt)) {
        return $.evolve({
          statusBanner: failBanner("Ingresá cuánto querés sumar o restar."),
        });
      }
      const signedDelta =
        f.direction === "remove" ? -amountOpt.value : amountOpt.value;
      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        RecordAdjustmentCommand.make({
          materialId: f.materialId,
          deltaQtyMillis: toQtyMillis(signedDelta),
          notes: f.notes.trim() || "Conteo a mano",
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    RequestedToggleHistory: ($, { materialId }) => {
      if ($.model.expandedHistoryMaterialId === materialId) {
        return $.evolve({
          expandedHistoryMaterialId: null,
          expandedPriceHistory: [],
          expandedMovements: [],
        });
      }
      return $.evolve({
        busy: true,
        ...CLEARED_CONFIRMATIONS,
        expandedMaterialActionsId: Option.some(materialId),
      }).run(
        LoadMaterialHistoryCommand.make({ materialId }).pipe(
          Command.map((res) => mapHistory(materialId, res))
        )
      );
    },

    CompletedLoadHistory: (
      $,
      { ok, materialId, priceHistory, movements, error }
    ) =>
      ok
        ? $.evolve({
            busy: false,
            expandedHistoryMaterialId: materialId,
            expandedPriceHistory: [...priceHistory],
            expandedMovements: [...movements],
          })
        : $.evolve({
            busy: false,
            statusBanner: Option.match(error, {
              onNone: () => failBanner(COPY_ERRORS.historyLoadFailed),
              onSome: failBanner,
            }),
          }),

    UpdatedDesignSearch: ($, { value }) => $.evolve({ designSearch: value }),

    OpenedDesignCategory: ($, { category }) =>
      $.evolve({
        designBrowseState: DesignBrowseState.CategoryGrid({ category }),
      }),

    ClosedDesignCategory: ($) =>
      $.evolve({
        designBrowseState: DesignBrowseState.Shelves(),
      }),

    OpenedDesignDetail: ($, { designId, returnToCategory }) =>
      $.evolve({
        designBrowseState: DesignBrowseState.Detail({
          designId,
          returnToCategory,
        }),
        designForm:
          $.model.designForm.anchorDesignId === designId
            ? $.model.designForm
            : EMPTY_DESIGN_FORM,
      }),

    ClosedDesignDetail: ($) =>
      $.evolve({
        designBrowseState: DesignBrowseState.match($.model.designBrowseState, {
          Shelves: () => DesignBrowseState.Shelves(),
          CategoryGrid: ({ category }) =>
            DesignBrowseState.CategoryGrid({ category }),
          Detail: ({ returnToCategory }) =>
            Option.match(returnToCategory, {
              onNone: () => DesignBrowseState.Shelves(),
              onSome: (category) =>
                DesignBrowseState.CategoryGrid({ category }),
            }),
        }),
        designEditForm: EMPTY_DESIGN_EDIT_FORM,
        recipeEditor: EMPTY_RECIPE_EDITOR,
        confirmingDeleteDesignPhoto: null,
        designForm:
          $.model.designForm.anchorDesignId === null
            ? $.model.designForm
            : EMPTY_DESIGN_FORM,
      }),

    ToggledNewDesignForm: ($) => {
      const isTopOpen =
        $.model.designForm.open && $.model.designForm.anchorDesignId === null;
      const defaultCategory = DesignBrowseState.match(
        $.model.designBrowseState,
        {
          Shelves: () => EMPTY_DESIGN_FORM.category,
          CategoryGrid: ({ category }) => category,
          Detail: () => EMPTY_DESIGN_FORM.category,
        }
      );
      return $.evolve({
        designBrowseState: DesignBrowseState.is("Detail")(
          $.model.designBrowseState
        )
          ? DesignBrowseState.Shelves()
          : $.model.designBrowseState,
        designForm: {
          ...EMPTY_DESIGN_FORM,
          open: !isTopOpen,
          category: isTopOpen ? EMPTY_DESIGN_FORM.category : defaultCategory,
        },
        designEditForm: isTopOpen
          ? $.model.designEditForm
          : EMPTY_DESIGN_EDIT_FORM,
        recipeEditor: isTopOpen ? $.model.recipeEditor : EMPTY_RECIPE_EDITOR,
      });
    },

    DuplicatedDesign: ($, { designId }) => {
      if (
        $.model.designForm.open &&
        $.model.designForm.anchorDesignId === designId
      ) {
        return $.evolve({
          ...CLEARED_CONFIRMATIONS,
          designForm: EMPTY_DESIGN_FORM,
        });
      }
      const found = currentWorkspace($.queries.workspace, $.model).designs.find(
        (d) => d.design.id === designId
      );
      if (!found) return $.model;
      return $.evolve({
        designBrowseState: ensureDesignDetailState(
          $.model.designBrowseState,
          found.design.id
        ),
        designEditForm: EMPTY_DESIGN_EDIT_FORM,
        recipeEditor: EMPTY_RECIPE_EDITOR,
        designForm: {
          ...EMPTY_DESIGN_FORM,
          open: true,
          anchorDesignId: found.design.id,
          name: `${found.design.name} (copia)`,
          sku: found.design.sku,
          category: found.design.category,
          wholesalePrice: formatInputMoney(found.design.wholesalePriceMicros),
          retailPrice: formatInputMoney(found.design.retailPriceMicros),
          notes: found.design.notes,
          photos: [],
          recipeLines: found.recipe.map((l) => ({
            materialId: l.materialId,
            qty: formatInputQty(l.qtyPerUnitMillis),
            notes: l.notes,
          })),
        },
        ...CLEARED_CONFIRMATIONS,
      });
    },

    UpdatedNewDesignField: ($, { field, value }) => {
      const prev = $.model.designForm;
      let next = prev;
      if (field === "name") next = { ...prev, name: value };
      else if (field === "sku") next = { ...prev, sku: value };
      else if (field === "category")
        next = {
          ...prev,
          category: value,
          customCategory:
            value === CUSTOM_DESIGN_CATEGORY_VALUE ? prev.customCategory : "",
        };
      else if (field === "customCategory")
        next = { ...prev, customCategory: value };
      else if (field === "wholesalePrice")
        next = { ...prev, wholesalePrice: value };
      else if (field === "retailPrice") next = { ...prev, retailPrice: value };
      else if (field === "notes") next = { ...prev, notes: value };
      return $.evolve({ designForm: next });
    },

    ToggledNewDesignMaterialPicker: ($, { open }) =>
      $.evolve({
        designForm: {
          ...$.model.designForm,
          addMaterialOpen: open,
        },
      }),

    PickedNewDesignMaterial: ($, { materialId }) => {
      const nextId = Option.getOrElse(materialId, () => "");
      return $.evolve({
        statusBanner: Option.isSome(materialId)
          ? Option.none()
          : $.model.statusBanner,
        designForm: {
          ...$.model.designForm,
          addMaterialId: nextId,
        },
      });
    },

    UpdatedNewDesignMaterialQuery: ($, { query, clearSelection }) => {
      const prev = $.model.designForm;
      const updated = resolveMaterialQueryUpdate(
        prev.addMaterialId,
        query,
        clearSelection,
        currentWorkspace($.queries.workspace, $.model).materials
      );
      return $.evolve({
        designForm: {
          ...prev,
          addMaterialId: updated.addMaterialId,
          addMaterialQuery: updated.addMaterialQuery,
        },
      });
    },

    UpdatedNewDesignRecipeAddQty: ($, { value }) =>
      $.evolve({
        designForm: {
          ...$.model.designForm,
          addQty: value,
        },
      }),

    AddedNewDesignRecipeLine: ($) => {
      const f = $.model.designForm;
      const added = addDraftRecipeLine(
        f.recipeLines,
        f.addMaterialId,
        f.addQty
      );
      if (!added.ok) {
        return $.evolve({
          statusBanner: failBanner(added.message),
        });
      }
      return $.evolve({
        statusBanner: Option.none(),
        designForm: {
          ...f,
          addMaterialId: "",
          addMaterialQuery: "",
          addMaterialOpen: false,
          addQty: "",
          recipeLines: [...added.lines],
        },
      });
    },

    UpdatedNewDesignRecipeLineQty: ($, { materialId, value }) =>
      $.evolve({
        designForm: {
          ...$.model.designForm,
          recipeLines: $.model.designForm.recipeLines.map((l) =>
            l.materialId === materialId ? { ...l, qty: value } : l
          ),
        },
      }),

    RemovedNewDesignRecipeLine: ($, { materialId }) =>
      $.evolve({
        designForm: {
          ...$.model.designForm,
          recipeLines: $.model.designForm.recipeLines.filter(
            (l) => l.materialId !== materialId
          ),
        },
      }),

    SubmittedNewDesignType: ($) => {
      const rawName = $.model.designForm.customCategory.trim();
      if (rawName.length === 0) {
        return $.evolve({
          statusBanner: failBanner("Escribí el nombre del nuevo tipo."),
        });
      }
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        designForm: { ...$.model.designForm, savingCustomType: true },
        statusBanner: Option.none(),
      }).run(
        AddDesignTypeCommand.make({ name: rawName }).pipe(
          Command.map(mapAddDesignType)
        )
      );
    },

    CompletedAddDesignType: ($, { ok, name, customDesignTypes, message }) => {
      if (!ok) {
        return $.evolve({
          ...CLEARED_CONFIRMATIONS,
          designForm: { ...$.model.designForm, savingCustomType: false },
          statusBanner: failBanner(message),
        });
      }
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        optimisticDesignTypes: [...customDesignTypes],
        designForm: {
          ...$.model.designForm,
          category: name,
          customCategory: "",
          savingCustomType: false,
        },
        statusBanner: okBanner(message),
      });
    },

    PickedDesignPhotos: ($, { files }) => {
      const remaining = MAX_DESIGN_PHOTOS - $.model.designForm.photos.length;
      if (remaining <= 0) {
        return $.evolve({
          statusBanner: failBanner(
            `Podés subir hasta ${MAX_DESIGN_PHOTOS} fotos por modelo.`
          ),
        });
      }
      const accepted = files.slice(0, remaining);
      if (accepted.length === 0) return $.model;
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        designForm: { ...$.model.designForm, preparingPhotos: true },
        statusBanner:
          files.length > remaining
            ? failBanner(
                `Tomamos ${remaining} fotos más (el máximo es ${MAX_DESIGN_PHOTOS} por modelo).`
              )
            : Option.none(),
      }).run(
        PreparePhotoFilesCommand.make({ files: accepted }).pipe(
          Command.map((res) =>
            AppMessage.CompletedPrepareDesignPhotos({
              photos: [...res.photos],
              failedCount: res.failedCount,
            })
          )
        )
      );
    },

    RejectedDesignPhotos: ($, { reason }) =>
      $.evolve({
        statusBanner: failBanner(rejectPhotoMessage(reason)),
      }),

    CompletedPrepareDesignPhotos: ($, { photos, failedCount }) => {
      const merged = [...$.model.designForm.photos, ...photos].slice(
        0,
        MAX_DESIGN_PHOTOS
      );
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        designForm: {
          ...$.model.designForm,
          photos: merged,
          preparingPhotos: false,
        },
        statusBanner:
          failedCount > 0
            ? failBanner(
                "No pudimos leer alguna de las fotos. Probá con JPG o PNG."
              )
            : $.model.statusBanner,
      });
    },

    RemovedDraftDesignPhoto: ($, { photoId }) =>
      $.evolve({
        designForm: {
          ...$.model.designForm,
          photos: $.model.designForm.photos.filter(
            (photo) => photo.id !== photoId
          ),
        },
      }),

    PickedExistingDesignPhotos: ($, { designId, files }) => {
      const target = currentWorkspace(
        $.queries.workspace,
        $.model
      ).designs.find((d) => d.design.id === designId);
      const existingCount = target ? target.photos.length : 0;
      const remaining = MAX_DESIGN_PHOTOS - existingCount;
      if (remaining <= 0) {
        return $.evolve({
          statusBanner: failBanner(
            `Este modelo ya tiene el máximo de ${MAX_DESIGN_PHOTOS} fotos.`
          ),
        });
      }
      const accepted = files.slice(0, remaining);
      if (accepted.length === 0) return $.model;
      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        PreparePhotoFilesCommand.make({ files: accepted }).pipe(
          Command.map((res) =>
            AppMessage.CompletedPrepareExistingDesignPhotos({
              designId,
              photos: [...res.photos],
              failedCount: res.failedCount,
            })
          )
        )
      );
    },

    CompletedPrepareExistingDesignPhotos: (
      $,
      { designId, photos, failedCount }
    ) => {
      if (photos.length === 0) {
        return $.evolve({
          busy: false,
          ...CLEARED_CONFIRMATIONS,
          statusBanner: failBanner(
            failedCount > 0
              ? "No pudimos leer esas fotos. Probá con JPG o PNG."
              : "Elegí al menos una foto."
          ),
        });
      }
      return $.evolve({
        busy: true,
        ...CLEARED_CONFIRMATIONS,
      }).run(
        AddDesignPhotosCommand.make({
          designId,
          photos: photos.map((p) => ({
            mimeType: p.mimeType,
            dataBase64: p.dataUrl,
          })),
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    RequestedConfirmDeleteDesignPhoto: ($, { designId, photoId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            confirmingCancelCommissionId: null,
            confirmingVoidSaleId: null,
            confirmingVoidExpenseId: null,
            confirmingDeleteDesignPhoto: { designId, photoId },
          }),

    DismissedConfirmDeleteDesignPhoto: ($) =>
      $.evolve({ confirmingDeleteDesignPhoto: null }),

    RequestedDeleteDesignPhoto: ($, { designId, photoId }) =>
      $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        DeleteDesignPhotoCommand.make({ designId, photoId }).pipe(
          Command.map((res) => mapMutation(res))
        )
      ),

    SubmittedNewDesign: ($) => {
      const f = $.model.designForm;
      if (f.preparingPhotos || f.savingCustomType) {
        return $.evolve({
          statusBanner: failBanner(
            f.preparingPhotos
              ? COPY_ERRORS.waitingForPhotos
              : COPY_ERRORS.waitingForDesignType
          ),
        });
      }
      if (f.name.trim().length === 0) {
        return $.evolve({
          statusBanner: failBanner("Escribí un nombre para este modelo."),
        });
      }
      const resolvedCategory =
        f.category === CUSTOM_DESIGN_CATEGORY_VALUE
          ? f.customCategory.trim()
          : f.category;
      if (resolvedCategory.length === 0) {
        return $.evolve({
          statusBanner: failBanner("Escribí el nombre del nuevo tipo."),
        });
      }
      const wholesaleStr = f.wholesalePrice.trim();
      let wholesalePriceMicros: number | null = null;
      if (wholesaleStr.length > 0) {
        const wholesaleOpt = toCostMicrosChecked(wholesaleStr);
        if (Option.isNone(wholesaleOpt)) {
          return $.evolve({
            statusBanner: failBanner(
              "El precio de venta a local tiene que ser un número válido (o dejalo vacío)."
            ),
          });
        }
        wholesalePriceMicros = wholesaleOpt.value;
      }

      const retailStr = f.retailPrice.trim();
      let retailPriceMicros: number | null = null;
      if (retailStr.length > 0) {
        const retailOpt = toCostMicrosChecked(retailStr);
        if (Option.isNone(retailOpt)) {
          return $.evolve({
            statusBanner: failBanner(
              "El precio de venta directa tiene que ser un número válido (o dejalo vacío)."
            ),
          });
        }
        retailPriceMicros = retailOpt.value;
      }

      const recipeResult = parseRecipeSubmission(
        f.recipeLines,
        f.addMaterialId,
        f.addQty
      );
      if (!recipeResult.ok) {
        return $.evolve({
          statusBanner: failBanner(recipeResult.message),
        });
      }

      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        CreateDesignCommand.make({
          name: f.name.trim(),
          sku: f.sku.trim(),
          category: resolvedCategory,
          wholesalePriceMicros,
          retailPriceMicros,
          notes: f.notes.trim(),
          recipe: [...recipeResult.lines],
          photos: f.photos.map((p) => ({
            mimeType: p.mimeType,
            dataBase64: p.dataUrl,
          })),
        }).pipe(Command.map(mapCreateDesign))
      );
    },

    CompletedCreateDesign: ($, { ok, design, message }) => {
      if (!ok || !design) {
        return $.evolve({
          busy: false,
          ...CLEARED_CONFIRMATIONS,
          statusBanner: failBanner(message),
        });
      }
      const returnToCategory = DesignBrowseState.match(
        $.model.designBrowseState,
        {
          Shelves: () => Option.none<string>(),
          CategoryGrid: ({ category }) => Option.some(category),
          Detail: ({ returnToCategory: existing }) => existing,
        }
      );
      return $.evolve({
        busy: false,
        optimisticDesign: design,
        designBrowseState: DesignBrowseState.Detail({
          designId: design.design.id,
          returnToCategory,
        }),
        designForm: EMPTY_DESIGN_FORM,
        designEditForm: EMPTY_DESIGN_EDIT_FORM,
        recipeEditor:
          design.recipe.length === 0
            ? {
                ...EMPTY_RECIPE_EDITOR,
                designId: design.design.id,
              }
            : EMPTY_RECIPE_EDITOR,
        statusBanner: okBanner(message),
      });
    },

    OpenedDesignEditor: ($, { designId }) => {
      const found = currentWorkspace($.queries.workspace, $.model).designs.find(
        (d) => d.design.id === designId
      );
      if (!found) return $.model;
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        designBrowseState: ensureDesignDetailState(
          $.model.designBrowseState,
          designId
        ),
        designForm:
          $.model.designForm.anchorDesignId === null
            ? $.model.designForm
            : EMPTY_DESIGN_FORM,
        recipeEditor: EMPTY_RECIPE_EDITOR,
        designEditForm: {
          designId,
          name: found.design.name,
          sku: found.design.sku,
          category: found.design.category,
          customCategory: "",
          wholesalePrice: formatInputMoney(found.design.wholesalePriceMicros),
          retailPrice: formatInputMoney(found.design.retailPriceMicros),
          notes: found.design.notes,
        },
      });
    },

    ClosedDesignEditor: ($) =>
      $.evolve({ designEditForm: EMPTY_DESIGN_EDIT_FORM }),

    UpdatedEditDesignField: ($, { field, value }) => {
      const prev = $.model.designEditForm;
      let next = prev;
      if (field === "name") next = { ...prev, name: value };
      else if (field === "sku") next = { ...prev, sku: value };
      else if (field === "category")
        next = {
          ...prev,
          category: value,
          customCategory:
            value === CUSTOM_DESIGN_CATEGORY_VALUE ? prev.customCategory : "",
        };
      else if (field === "customCategory")
        next = { ...prev, customCategory: value };
      else if (field === "wholesalePrice")
        next = { ...prev, wholesalePrice: value };
      else if (field === "retailPrice") next = { ...prev, retailPrice: value };
      else if (field === "notes") next = { ...prev, notes: value };
      return $.evolve({ designEditForm: next });
    },

    SubmittedEditDesign: ($) => {
      const f = $.model.designEditForm;
      if (!f.designId) return $.model;
      if (f.name.trim().length === 0) {
        return $.evolve({
          statusBanner: failBanner("Escribí un nombre para este modelo."),
        });
      }
      const resolvedCategory =
        f.category === CUSTOM_DESIGN_CATEGORY_VALUE
          ? f.customCategory.trim()
          : f.category;
      if (resolvedCategory.length === 0) {
        return $.evolve({
          statusBanner: failBanner("Escribí el nombre del nuevo tipo."),
        });
      }

      const wholesaleStr = f.wholesalePrice.trim();
      let wholesalePriceMicros: number | null = null;
      if (wholesaleStr.length > 0) {
        const wholesaleOpt = toCostMicrosChecked(wholesaleStr);
        if (Option.isNone(wholesaleOpt)) {
          return $.evolve({
            statusBanner: failBanner(
              "El precio de venta a local tiene que ser un número válido (o dejalo vacío)."
            ),
          });
        }
        wholesalePriceMicros = wholesaleOpt.value;
      }

      const retailStr = f.retailPrice.trim();
      let retailPriceMicros: number | null = null;
      if (retailStr.length > 0) {
        const retailOpt = toCostMicrosChecked(retailStr);
        if (Option.isNone(retailOpt)) {
          return $.evolve({
            statusBanner: failBanner(
              "El precio de venta directa tiene que ser un número válido (o dejalo vacío)."
            ),
          });
        }
        retailPriceMicros = retailOpt.value;
      }

      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        UpdateDesignCommand.make({
          designId: f.designId,
          name: f.name.trim(),
          sku: f.sku.trim(),
          category: resolvedCategory,
          wholesalePriceMicros,
          retailPriceMicros,
          notes: f.notes.trim(),
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    OpenedRecipeEditor: ($, { designId }) => {
      const found = currentWorkspace($.queries.workspace, $.model).designs.find(
        (d) => d.design.id === designId
      );
      return $.evolve({
        ...CLEARED_CONFIRMATIONS,
        designBrowseState: ensureDesignDetailState(
          $.model.designBrowseState,
          designId
        ),
        designForm:
          $.model.designForm.anchorDesignId === null
            ? $.model.designForm
            : EMPTY_DESIGN_FORM,
        designEditForm: EMPTY_DESIGN_EDIT_FORM,
        recipeEditor: {
          designId,
          lines: found
            ? found.recipe.map((l) => ({
                materialId: l.materialId,
                qty: formatInputQty(l.qtyPerUnitMillis),
                notes: l.notes,
              }))
            : [],
          addMaterialId: "",
          addMaterialQuery: "",
          addMaterialOpen: false,
          addQty: "",
        },
      });
    },

    ClosedRecipeEditor: ($) => $.evolve({ recipeEditor: EMPTY_RECIPE_EDITOR }),

    UpdatedRecipeAddField: ($, { field, value }) => {
      const prev = $.model.recipeEditor;
      let next = prev;
      if (field === "addMaterialId") {
        const selected = currentWorkspace(
          $.queries.workspace,
          $.model
        ).materials.find((m) => m.id === value);
        next = {
          ...prev,
          addMaterialId: value,
          addMaterialQuery: selected ? formatMaterialOptionLabel(selected) : "",
          addMaterialOpen: false,
        };
      } else if (field === "addQty") {
        next = { ...prev, addQty: value };
      }
      return $.evolve({ recipeEditor: next });
    },

    ToggledRecipeMaterialPicker: ($, { open }) =>
      $.evolve({
        recipeEditor: {
          ...$.model.recipeEditor,
          addMaterialOpen: open,
        },
      }),

    PickedRecipeMaterial: ($, { materialId }) => {
      const nextId = Option.getOrElse(materialId, () => "");
      return $.evolve({
        statusBanner: Option.isSome(materialId)
          ? Option.none()
          : $.model.statusBanner,
        recipeEditor: {
          ...$.model.recipeEditor,
          addMaterialId: nextId,
        },
      });
    },

    UpdatedRecipeMaterialQuery: ($, { query, clearSelection }) => {
      const prev = $.model.recipeEditor;
      const updated = resolveMaterialQueryUpdate(
        prev.addMaterialId,
        query,
        clearSelection,
        currentWorkspace($.queries.workspace, $.model).materials
      );
      return $.evolve({
        recipeEditor: {
          ...prev,
          addMaterialId: updated.addMaterialId,
          addMaterialQuery: updated.addMaterialQuery,
        },
      });
    },

    AddedRecipeDraftLine: ($) => {
      const ed = $.model.recipeEditor;
      const added = addDraftRecipeLine(ed.lines, ed.addMaterialId, ed.addQty);
      if (!added.ok) {
        return $.evolve({
          statusBanner: failBanner(added.message),
        });
      }
      return $.evolve({
        statusBanner: Option.none(),
        recipeEditor: {
          ...ed,
          addMaterialId: "",
          addMaterialQuery: "",
          addMaterialOpen: false,
          addQty: "",
          lines: [...added.lines],
        },
      });
    },

    UpdatedRecipeLineQty: ($, { materialId, value }) =>
      $.evolve({
        recipeEditor: {
          ...$.model.recipeEditor,
          lines: $.model.recipeEditor.lines.map((l) =>
            l.materialId === materialId ? { ...l, qty: value } : l
          ),
        },
      }),

    RemovedRecipeDraftLine: ($, { materialId }) =>
      $.evolve({
        recipeEditor: {
          ...$.model.recipeEditor,
          lines: $.model.recipeEditor.lines.filter(
            (l) => l.materialId !== materialId
          ),
        },
      }),

    SubmittedRecipe: ($) => {
      const ed = $.model.recipeEditor;
      if (!ed.designId) return $.model;
      const recipeResult = parseRecipeSubmission(
        ed.lines,
        ed.addMaterialId,
        ed.addQty
      );
      if (!recipeResult.ok) {
        return $.evolve({
          statusBanner: failBanner(recipeResult.message),
        });
      }
      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        SaveRecipeCommand.make({
          designId: ed.designId,
          lines: [...recipeResult.lines],
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    SelectedStockTabMode: ($, { mode }) =>
      $.evolve({
        stockTabMode: mode,
        confirmingCancelCommissionId: null,
        confirmingVoidSaleId: null,
        confirmingVoidExpenseId: null,
        confirmingDeleteDesignPhoto: null,
      }),

    UpdatedStockSearch: ($, { value }) =>
      $.evolve({ stockSearch: value, ...CLEARED_CONFIRMATIONS }),

    ToggledStockShowZero: ($) =>
      $.evolve({
        stockShowZero: !$.model.stockShowZero,
        ...CLEARED_CONFIRMATIONS,
      }),

    SelectedSalesChannelFilter: ($, { channel }) => {
      const nextSeq = $.model.salesRequestSeq + 1;
      const activeMonth = $.model.salesMonthFilter || null;
      const activeChannel = channel === "all" ? null : channel;
      if (activeMonth === null && activeChannel === null) {
        return $.evolve({
          salesChannelFilter: channel,
          salesPageOverride: null,
          salesLoading: false,
          salesLoadError: null,
          statusBanner: clearSalesErrorBanner($.model),
          salesRetryAppend: false,
          salesRequestSeq: nextSeq,
          ...CLEARED_CONFIRMATIONS,
        });
      }
      return $.evolve({
        salesChannelFilter: channel,
        salesPageOverride: null,
        salesLoading: true,
        salesLoadError: null,
        statusBanner: clearSalesErrorBanner($.model),
        salesRetryAppend: false,
        salesRequestSeq: nextSeq,
        ...CLEARED_CONFIRMATIONS,
      }).run(
        LoadSalesCommand.make({
          requestSeq: nextSeq,
          monthKey: activeMonth,
          channel: activeChannel,
          limit: 50,
          cursorSoldAt: null,
          cursorId: null,
          append: false,
        }).pipe(Command.map(mapSalesPage))
      );
    },

    SelectedSalesMonthFilter: ($, { monthKey }) => {
      const nextSeq = $.model.salesRequestSeq + 1;
      const nextExpSeq = $.model.expensesRequestSeq + 1;
      const activeMonth = monthKey || null;
      const activeChannel =
        $.model.salesChannelFilter === "all"
          ? null
          : $.model.salesChannelFilter;
      if (activeMonth === null && activeChannel === null) {
        return $.evolve({
          salesMonthFilter: monthKey,
          salesPageOverride: null,
          salesLoading: false,
          salesLoadError: null,
          statusBanner: clearSalesErrorBanner($.model),
          salesRetryAppend: false,
          salesRequestSeq: nextSeq,
          expensesPageOverride: null,
          expensesLoading: false,
          expensesLoadError: null,
          expensesRetryAppend: false,
          expensesRequestSeq: nextExpSeq,
          ...CLEARED_CONFIRMATIONS,
        });
      }
      if (activeMonth === null) {
        return $.evolve({
          salesMonthFilter: monthKey,
          salesPageOverride: null,
          salesLoading: true,
          salesLoadError: null,
          statusBanner: clearSalesErrorBanner($.model),
          salesRetryAppend: false,
          salesRequestSeq: nextSeq,
          expensesPageOverride: null,
          expensesLoading: false,
          expensesLoadError: null,
          expensesRetryAppend: false,
          expensesRequestSeq: nextExpSeq,
          ...CLEARED_CONFIRMATIONS,
        }).run(
          LoadSalesCommand.make({
            requestSeq: nextSeq,
            monthKey: null,
            channel: activeChannel,
            limit: 50,
            cursorSoldAt: null,
            cursorId: null,
            append: false,
          }).pipe(Command.map(mapSalesPage))
        );
      }
      return $.evolve({
        salesMonthFilter: monthKey,
        salesPageOverride: null,
        salesLoading: true,
        salesLoadError: null,
        statusBanner: clearSalesErrorBanner($.model),
        salesRetryAppend: false,
        salesRequestSeq: nextSeq,
        expensesPageOverride: null,
        expensesLoading: true,
        expensesLoadError: null,
        expensesRetryAppend: false,
        expensesRequestSeq: nextExpSeq,
        ...CLEARED_CONFIRMATIONS,
      }).run(
        LoadSalesCommand.make({
          requestSeq: nextSeq,
          monthKey: activeMonth,
          channel: activeChannel,
          limit: 50,
          cursorSoldAt: null,
          cursorId: null,
          append: false,
        }).pipe(Command.map(mapSalesPage)),
        LoadExpensesCommand.make({
          requestSeq: nextExpSeq,
          monthKey: activeMonth,
          limit: 50,
          cursorIncurredAt: null,
          cursorId: null,
          append: false,
        }).pipe(Command.map(mapExpensesPage))
      );
    },

    RequestedLoadMoreSales: ($) => {
      const ws = currentWorkspace($.queries.workspace, $.model);
      if ($.model.salesLoading || !ws.salesHasMore) {
        return $.model;
      }
      const last = ws.sales.at(-1);
      if (!last) return $.model;
      const nextSeq = $.model.salesRequestSeq + 1;
      return $.evolve({
        salesLoading: true,
        salesLoadError: null,
        salesRetryAppend: true,
        statusBanner: clearSalesErrorBanner($.model),
        salesRequestSeq: nextSeq,
      }).run(
        LoadSalesCommand.make({
          requestSeq: nextSeq,
          monthKey: $.model.salesMonthFilter || null,
          channel:
            $.model.salesChannelFilter === "all"
              ? null
              : $.model.salesChannelFilter,
          limit: 50,
          cursorSoldAt: last.soldAt,
          cursorId: last.id,
          append: true,
        }).pipe(Command.map(mapSalesPage))
      );
    },

    RequestedRetrySales: ($) => {
      if ($.model.salesLoading) return $.model;
      const nextSeq = $.model.salesRequestSeq + 1;
      const activeMonth = $.model.salesMonthFilter || null;
      const activeChannel =
        $.model.salesChannelFilter === "all"
          ? null
          : $.model.salesChannelFilter;
      const last = $.model.salesRetryAppend
        ? currentWorkspace($.queries.workspace, $.model).sales.at(-1)
        : undefined;
      const append = last !== undefined;
      return $.evolve({
        salesLoading: true,
        salesLoadError: null,
        salesRequestSeq: nextSeq,
        statusBanner: clearSalesErrorBanner($.model),
      }).run(
        LoadSalesCommand.make({
          requestSeq: nextSeq,
          monthKey: activeMonth,
          channel: activeChannel,
          limit: 50,
          cursorSoldAt: last ? last.soldAt : null,
          cursorId: last ? last.id : null,
          append,
        }).pipe(Command.map(mapSalesPage))
      );
    },

    CompletedLoadSales: (
      $,
      { ok, requestSeq, sales, hasMore, append, error }
    ) => {
      if (requestSeq !== $.model.salesRequestSeq) {
        return $.model;
      }
      if (!ok) {
        const message = Option.getOrElse(
          error,
          () => "No se pudieron cargar las ventas filtradas."
        );
        const isDialogOpen =
          $.model.sellForm.open ||
          $.model.finishedStockAdjustForm.open ||
          $.model.localTransferForm.open ||
          $.model.commissionForm.open ||
          $.model.expenseForm.open;
        return $.evolve({
          salesLoading: false,
          salesLoadError: message,
          statusBanner: isDialogOpen
            ? $.model.statusBanner
            : failBanner(message),
        });
      }
      const existingSales = currentWorkspace(
        $.queries.workspace,
        $.model
      ).sales;
      const nextSales = append
        ? [
            ...existingSales,
            ...sales.filter(
              (item) => !existingSales.some((prev) => prev.id === item.id)
            ),
          ]
        : [...sales];
      const nextBanner = clearSalesErrorBanner($.model);
      return $.evolve({
        salesLoading: false,
        salesLoadError: null,
        salesRetryAppend: false,
        statusBanner: nextBanner,
        salesPageOverride: {
          sales: nextSales,
          hasMore,
        },
      });
    },

    RequestedLoadMoreExpenses: ($) => {
      const ws = currentWorkspace($.queries.workspace, $.model);
      if ($.model.expensesLoading || !ws.expensesHasMore) {
        return $.model;
      }
      const last = ws.expenses.at(-1);
      if (!last) return $.model;
      const nextSeq = $.model.expensesRequestSeq + 1;
      return $.evolve({
        expensesLoading: true,
        expensesLoadError: null,
        expensesRetryAppend: true,
        expensesRequestSeq: nextSeq,
      }).run(
        LoadExpensesCommand.make({
          requestSeq: nextSeq,
          monthKey: $.model.salesMonthFilter || null,
          limit: 50,
          cursorIncurredAt: last.incurredAt,
          cursorId: last.id,
          append: true,
        }).pipe(Command.map(mapExpensesPage))
      );
    },

    RequestedRetryExpenses: ($) => {
      if ($.model.expensesLoading) return $.model;
      const nextSeq = $.model.expensesRequestSeq + 1;
      const activeMonth = $.model.salesMonthFilter || null;
      const last = $.model.expensesRetryAppend
        ? currentWorkspace($.queries.workspace, $.model).expenses.at(-1)
        : undefined;
      return $.evolve({
        expensesLoading: true,
        expensesLoadError: null,
        expensesRequestSeq: nextSeq,
      }).run(
        LoadExpensesCommand.make({
          requestSeq: nextSeq,
          monthKey: activeMonth,
          limit: 50,
          cursorIncurredAt: last ? last.incurredAt : null,
          cursorId: last ? last.id : null,
          append: Boolean(last),
        }).pipe(Command.map(mapExpensesPage))
      );
    },

    CompletedLoadExpenses: (
      $,
      { ok, requestSeq, expenses, hasMore, append, error }
    ) => {
      if (requestSeq !== $.model.expensesRequestSeq) {
        return $.model;
      }
      if (!ok) {
        const message = Option.getOrElse(
          error,
          () => "No se pudieron cargar los gastos del período."
        );
        return $.evolve({
          expensesLoading: false,
          expensesLoadError: message,
        });
      }
      const existing = currentWorkspace($.queries.workspace, $.model).expenses;
      const nextExpenses = append
        ? [
            ...existing,
            ...expenses.filter(
              (item) => !existing.some((prev) => prev.id === item.id)
            ),
          ]
        : [...expenses];
      return $.evolve({
        expensesLoading: false,
        expensesLoadError: null,
        expensesRetryAppend: false,
        expensesPageOverride: {
          expenses: nextExpenses,
          hasMore,
        },
      });
    },

    OpenedSellModal: ($, { designId, stockSource }) => {
      const entry = currentWorkspace($.queries.workspace, $.model).designs.find(
        (d) => d.design.id === designId
      );
      if (!entry) return $.model;
      const source: "studio" | "local" = stockSource ?? "studio";
      let defaultChannel: "direct" | "wholesale" = "wholesale";
      if (
        source !== "local" &&
        (entry.design.retailPriceMicros !== null ||
          entry.design.wholesalePriceMicros === null)
      ) {
        defaultChannel = "direct";
      }
      const defaultPriceMicros =
        defaultChannel === "direct"
          ? entry.design.retailPriceMicros
          : entry.design.wholesalePriceMicros;
      return $.evolve({
        statusBanner: Option.none(),
        sellForm: {
          open: true,
          designId,
          stockSource: source,
          quantity: "1",
          channel: defaultChannel,
          clientName: "",
          unitPrice: formatInputMoney(defaultPriceMicros),
          notes: "",
        },
      });
    },

    ClosedSellModal: ($) =>
      $.evolve({ sellForm: EMPTY_SELL_FORM, statusBanner: Option.none() }),

    SteppedSellQty: ($, { delta }) => {
      const form = $.model.sellForm;
      const entry = currentWorkspace($.queries.workspace, $.model).designs.find(
        (d) => d.design.id === form.designId
      );
      const available =
        form.stockSource === "local"
          ? (entry?.design.localStockQty ?? 1)
          : (entry?.design.finishedStockQty ?? 1);
      const maxQty = Math.max(1, available);
      const current = Math.trunc(Number(form.quantity));
      const base = Number.isFinite(current) && current >= 1 ? current : 1;
      const next = Math.max(1, Math.min(maxQty, base + delta));
      return $.evolve({
        sellForm: { ...form, quantity: String(next) },
      });
    },

    SelectedSellChannel: ($, { channel }) => {
      const form = $.model.sellForm;
      const entry = currentWorkspace($.queries.workspace, $.model).designs.find(
        (d) => d.design.id === form.designId
      );
      let suggestedMicros: number | null = null;
      if (entry) {
        suggestedMicros =
          channel === "direct"
            ? entry.design.retailPriceMicros
            : entry.design.wholesalePriceMicros;
      }
      return $.evolve({
        sellForm: {
          ...form,
          channel,
          unitPrice: formatInputMoney(suggestedMicros),
        },
      });
    },

    UpdatedSellField: ($, { field, value }) =>
      $.evolve({
        sellForm: { ...$.model.sellForm, [field]: value },
      }),

    SubmittedSale: ($) => {
      if ($.model.busy) return $.model;
      const form = $.model.sellForm;
      if (!form.designId) return $.model;
      const qtyOpt = parseStrictPositiveInt(form.quantity);
      if (Option.isNone(qtyOpt)) {
        return $.evolve({
          statusBanner: failBanner(
            "La cantidad vendida debe ser un número entero mayor a 0."
          ),
        });
      }
      const entry = currentWorkspace($.queries.workspace, $.model).designs.find(
        (d) => d.design.id === form.designId
      );
      if (entry) {
        const available =
          form.stockSource === "local"
            ? entry.design.localStockQty
            : entry.design.finishedStockQty;
        if (qtyOpt.value > available) {
          return $.evolve({
            statusBanner: failBanner(
              form.stockSource === "local"
                ? `Solo tenés ${available} en el local.`
                : `Solo tenés ${available} en taller.`
            ),
          });
        }
      }
      const priceOpt = toCostMicrosChecked(form.unitPrice);
      if (Option.isNone(priceOpt)) {
        return $.evolve({
          statusBanner: failBanner("Ingresá un precio unitario válido."),
        });
      }
      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        RecordSaleCommand.make({
          designId: form.designId,
          quantitySold: qtyOpt.value,
          channel: form.stockSource === "local" ? "wholesale" : form.channel,
          stockSource: form.stockSource,
          clientName:
            form.stockSource === "local" || form.channel !== "direct"
              ? ""
              : form.clientName.trim(),
          unitPriceMicros: priceOpt.value,
          notes: form.notes.trim(),
        }).pipe(Command.map((res) => mapMutation(res, "sell")))
      );
    },

    RequestedConfirmVoidSale: ($, { saleId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            confirmingCancelCommissionId: null,
            confirmingVoidSaleId: saleId,
            confirmingVoidExpenseId: null,
            confirmingDeleteDesignPhoto: null,
          }),

    DismissedConfirmVoidSale: ($) => $.evolve({ confirmingVoidSaleId: null }),

    RequestedVoidSale: ($, { saleId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            busy: true,
            statusBanner: Option.none(),
            ...CLEARED_CONFIRMATIONS,
          }).run(
            VoidSaleCommand.make({ saleId }).pipe(
              Command.map((res) => mapMutation(res, "sell"))
            )
          ),

    OpenedLocalTransferModal: ($, { direction, designId }) => {
      const initialQuantities: Record<string, string> = {};
      if (designId) {
        initialQuantities[designId] = "1";
      }
      return $.evolve({
        statusBanner: Option.none(),
        localTransferForm: {
          open: true,
          direction,
          quantities: initialQuantities,
          notes: "",
        },
      });
    },

    ClosedLocalTransferModal: ($) =>
      $.evolve({
        localTransferForm: EMPTY_LOCAL_TRANSFER_FORM,
        statusBanner: Option.none(),
      }),

    UpdatedLocalTransferQty: ($, { designId, value }) =>
      $.evolve({
        localTransferForm: {
          ...$.model.localTransferForm,
          quantities: {
            ...$.model.localTransferForm.quantities,
            [designId]: value,
          },
        },
      }),

    SteppedLocalTransferQty: ($, { designId, delta }) => {
      const form = $.model.localTransferForm;
      const entry = currentWorkspace($.queries.workspace, $.model).designs.find(
        (d) => d.design.id === designId
      );
      const maxQty =
        form.direction === "to_local"
          ? (entry?.design.finishedStockQty ?? 0)
          : (entry?.design.localStockQty ?? 0);
      const current = Math.trunc(Number(form.quantities[designId] ?? "0"));
      const base = Number.isFinite(current) && current > 0 ? current : 0;
      const next = Math.max(0, Math.min(maxQty, base + delta));
      return $.evolve({
        localTransferForm: {
          ...form,
          quantities: {
            ...form.quantities,
            [designId]: next === 0 ? "" : String(next),
          },
        },
      });
    },

    UpdatedLocalTransferNotes: ($, { value }) =>
      $.evolve({
        localTransferForm: {
          ...$.model.localTransferForm,
          notes: value,
        },
      }),

    SubmittedLocalTransfer: ($) => {
      if ($.model.busy) return $.model;
      const ws = currentWorkspace($.queries.workspace, $.model);
      const form = $.model.localTransferForm;
      const isToLocal = form.direction === "to_local";
      const availById = new Map<string, number>();
      for (const entry of ws.designs) {
        availById.set(
          entry.design.id,
          isToLocal ? entry.design.finishedStockQty : entry.design.localStockQty
        );
      }
      const items: Array<{
        readonly designId: string;
        readonly quantity: number;
      }> = [];
      for (const [designId, raw] of Object.entries(form.quantities)) {
        const trimmed = raw.trim();
        if (trimmed === "" || trimmed === "0") continue;
        const qtyOpt = parseStrictPositiveInt(trimmed);
        if (Option.isNone(qtyOpt)) {
          return $.evolve({
            statusBanner: failBanner(
              "Ingresá cantidades enteras válidas para mover."
            ),
          });
        }
        const avail = availById.get(designId) ?? 0;
        if (qtyOpt.value > avail) {
          return $.evolve({
            statusBanner: failBanner(
              "La cantidad en taller o en el local cambió. Revisá las cantidades antes de mover."
            ),
          });
        }
        items.push({ designId, quantity: qtyOpt.value });
      }
      if (items.length === 0) {
        return $.evolve({
          statusBanner: failBanner("Elegí al menos una pieza para mover."),
        });
      }
      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        TransferLocalStockCommand.make({
          direction: form.direction,
          items,
          notes: form.notes.trim(),
        }).pipe(Command.map((res) => mapMutation(res, "localTransfer")))
      );
    },

    OpenedCommissionModal: ($, { kind }) => {
      const { designs } = currentWorkspace($.queries.workspace, $.model);
      const defaultKind =
        kind ??
        (designs.length > 0 ? ("catalog" as const) : ("custom" as const));
      const firstDesign = designs[0] ?? null;
      return $.evolve({
        statusBanner: Option.none(),
        commissionForm: {
          ...EMPTY_COMMISSION_FORM,
          open: true,
          kind: defaultKind,
          designId: firstDesign?.design.id ?? "",
          unitPrice:
            defaultKind === "catalog" && firstDesign
              ? formatInputMoney(firstDesign.design.retailPriceMicros)
              : "",
        },
      });
    },

    ClosedCommissionModal: ($) =>
      $.evolve({
        commissionForm: EMPTY_COMMISSION_FORM,
        statusBanner: Option.none(),
      }),

    SelectedCommissionKind: ($, { kind }) => {
      const form = $.model.commissionForm;
      const { designs } = currentWorkspace($.queries.workspace, $.model);
      const chosenDesign =
        designs.find((d) => d.design.id === form.designId) ??
        designs[0] ??
        null;
      return $.evolve({
        commissionForm: {
          ...form,
          kind,
          designId: chosenDesign?.design.id ?? "",
          unitPrice:
            kind === "catalog" && chosenDesign
              ? formatInputMoney(chosenDesign.design.retailPriceMicros)
              : form.unitPrice,
        },
      });
    },

    UpdatedCommissionField: ($, { field, value }) => {
      const form = $.model.commissionForm;
      if (field === "designId") {
        const entry = currentWorkspace(
          $.queries.workspace,
          $.model
        ).designs.find((d) => d.design.id === value);
        return $.evolve({
          commissionForm: {
            ...form,
            designId: value,
            unitPrice: entry
              ? formatInputMoney(entry.design.retailPriceMicros)
              : form.unitPrice,
          },
        });
      }
      if (field === "addMaterialQuery") {
        return $.evolve({
          commissionForm: {
            ...form,
            addMaterialQuery: value,
            addMaterialId: "",
            addMaterialOpen: true,
          },
        });
      }
      return $.evolve({
        commissionForm: { ...form, [field]: value },
      });
    },

    OpenedCommissionMaterialPicker: ($) =>
      $.evolve({
        commissionForm: {
          ...$.model.commissionForm,
          addMaterialOpen: true,
        },
      }),

    SelectedCommissionMaterialOption: ($, { materialId }) => {
      const mat = currentWorkspace($.queries.workspace, $.model).materials.find(
        (m) => m.id === materialId
      );
      return $.evolve({
        commissionForm: {
          ...$.model.commissionForm,
          addMaterialId: materialId,
          addMaterialQuery: mat ? formatMaterialOptionLabel(mat) : "",
          addMaterialOpen: false,
        },
      });
    },

    AddedCommissionMaterialLine: ($) => {
      const form = $.model.commissionForm;
      const materialId = form.addMaterialId.trim();
      const qtyOpt = toQtyMillisChecked(form.addQty);
      if (!materialId || Option.isNone(qtyOpt)) return $.model;
      if (form.materials.some((line) => line.materialId === materialId)) {
        return $.model;
      }
      return $.evolve({
        commissionForm: {
          ...form,
          materials: [
            ...form.materials,
            { materialId, qty: form.addQty.trim(), notes: "" },
          ],
          addMaterialId: "",
          addMaterialQuery: "",
          addMaterialOpen: false,
          addQty: "",
        },
      });
    },

    UpdatedCommissionMaterialQty: ($, { materialId, value }) =>
      $.evolve({
        commissionForm: {
          ...$.model.commissionForm,
          materials: $.model.commissionForm.materials.map((line) =>
            line.materialId === materialId ? { ...line, qty: value } : line
          ),
        },
      }),

    RemovedCommissionMaterialLine: ($, { materialId }) =>
      $.evolve({
        commissionForm: {
          ...$.model.commissionForm,
          materials: $.model.commissionForm.materials.filter(
            (line) => line.materialId !== materialId
          ),
        },
      }),

    SubmittedCommission: ($) => {
      if ($.model.busy) return $.model;
      const form = $.model.commissionForm;
      const clientName = form.clientName.trim();
      if (clientName.length === 0) {
        return $.evolve({
          statusBanner: failBanner("Escribí el nombre de la clienta."),
        });
      }
      const qtyOpt = parseStrictPositiveInt(form.quantity);
      if (Option.isNone(qtyOpt)) {
        return $.evolve({
          statusBanner: failBanner("La cantidad debe ser un entero mayor a 0."),
        });
      }
      const priceOpt = toCostMicrosChecked(form.unitPrice);
      if (Option.isNone(priceOpt)) {
        return $.evolve({
          statusBanner: failBanner("Ingresá un precio unitario válido."),
        });
      }

      if (form.kind === "catalog") {
        const designId =
          form.designId ||
          currentWorkspace($.queries.workspace, $.model).designs[0]?.design
            .id ||
          "";
        if (!designId) {
          return $.evolve({
            statusBanner: failBanner("Elegí un modelo del catálogo."),
          });
        }
        return $.evolve({
          busy: true,
          statusBanner: Option.none(),
          ...CLEARED_CONFIRMATIONS,
        }).run(
          CreateCommissionCommand.make({
            clientName,
            kind: "catalog",
            designId,
            quantity: qtyOpt.value,
            unitPriceMicros: priceOpt.value,
            notes: form.notes.trim(),
          }).pipe(Command.map((res) => mapMutation(res, "commission")))
        );
      }

      const title = form.title.trim();
      if (title.length === 0) {
        return $.evolve({
          statusBanner: failBanner("Escribí qué pieza encargó."),
        });
      }

      const materialsResult = parseRecipeSubmission(
        form.materials,
        form.addMaterialId,
        form.addQty
      );
      if (!materialsResult.ok) {
        return $.evolve({
          statusBanner: failBanner(materialsResult.message),
        });
      }
      const parsedMaterials = materialsResult.lines.map((line) => ({
        materialId: line.materialId,
        qtyMillis: line.qtyPerUnitMillis,
      }));

      const manualCostRaw = form.manualCost.trim();
      let manualCostMicros = 0;
      if (parsedMaterials.length === 0 && manualCostRaw.length > 0) {
        const manualOpt = toCostMicrosChecked(manualCostRaw);
        if (Option.isNone(manualOpt)) {
          return $.evolve({
            statusBanner: failBanner("Ingresá un costo estimado válido."),
          });
        }
        manualCostMicros = manualOpt.value;
      }

      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        CreateCommissionCommand.make({
          clientName,
          kind: "custom",
          title,
          quantity: qtyOpt.value,
          unitPriceMicros: priceOpt.value,
          manualCostMicros,
          materials: parsedMaterials,
          notes: form.notes.trim(),
        }).pipe(Command.map((res) => mapMutation(res, "commission")))
      );
    },

    RequestedBuildCommission: ($, { commissionId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            busy: true,
            statusBanner: Option.none(),
            ...CLEARED_CONFIRMATIONS,
          }).run(
            BuildCommissionCommand.make({ commissionId }).pipe(
              Command.map((res) => mapMutation(res, "commission"))
            )
          ),

    RequestedDeliverCommission: ($, { commissionId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            busy: true,
            statusBanner: Option.none(),
            ...CLEARED_CONFIRMATIONS,
          }).run(
            DeliverCommissionCommand.make({ commissionId }).pipe(
              Command.map((res) => mapMutation(res, "commission"))
            )
          ),

    RequestedConfirmCancelCommission: ($, { commissionId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            confirmingCancelCommissionId: commissionId,
            confirmingVoidSaleId: null,
            confirmingVoidExpenseId: null,
            confirmingDeleteDesignPhoto: null,
          }),

    DismissedConfirmCancelCommission: ($) =>
      $.evolve({ confirmingCancelCommissionId: null }),

    RequestedCancelCommission: ($, { commissionId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            busy: true,
            statusBanner: Option.none(),
            ...CLEARED_CONFIRMATIONS,
          }).run(
            CancelCommissionCommand.make({ commissionId }).pipe(
              Command.map((res) => mapMutation(res, "commission"))
            )
          ),

    OpenedExpenseModal: ($) =>
      $.evolve({
        statusBanner: Option.none(),
        expenseForm: { ...EMPTY_EXPENSE_FORM, open: true },
      }),

    ClosedExpenseModal: ($) =>
      $.evolve({
        expenseForm: EMPTY_EXPENSE_FORM,
        statusBanner: Option.none(),
      }),

    UpdatedExpenseField: ($, { field, value }) => {
      if (field === "category") {
        const valid: ReadonlyArray<ShopExpenseCategory> = [
          "packaging",
          "shipping",
          "local_fee",
          "other",
        ];
        const category: ShopExpenseCategory = valid.includes(
          value as ShopExpenseCategory
        )
          ? (value as ShopExpenseCategory)
          : "other";
        return $.evolve({
          expenseForm: { ...$.model.expenseForm, category },
        });
      }
      return $.evolve({
        expenseForm: { ...$.model.expenseForm, [field]: value },
      });
    },

    SubmittedExpense: ($) => {
      if ($.model.busy) return $.model;
      const form = $.model.expenseForm;
      const title = form.title.trim();
      if (title.length === 0) {
        return $.evolve({
          statusBanner: failBanner("Escribí una descripción del gasto."),
        });
      }
      const amountOpt = toCostMicrosChecked(form.amount);
      if (Option.isNone(amountOpt) || amountOpt.value <= 0) {
        return $.evolve({
          statusBanner: failBanner("Ingresá un monto mayor a cero."),
        });
      }
      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        CreateExpenseCommand.make({
          title,
          amountMicros: amountOpt.value,
          category: form.category,
          notes: form.notes.trim(),
        }).pipe(Command.map((res) => mapMutation(res, "expense")))
      );
    },

    RequestedConfirmVoidExpense: ($, { expenseId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            confirmingCancelCommissionId: null,
            confirmingVoidSaleId: null,
            confirmingVoidExpenseId: expenseId,
            confirmingDeleteDesignPhoto: null,
          }),

    DismissedConfirmVoidExpense: ($) =>
      $.evolve({ confirmingVoidExpenseId: null }),

    RequestedVoidExpense: ($, { expenseId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            busy: true,
            statusBanner: Option.none(),
            ...CLEARED_CONFIRMATIONS,
          }).run(
            VoidExpenseCommand.make({ expenseId }).pipe(
              Command.map((res) => mapMutation(res, "expense"))
            )
          ),

    OpenedFinishedStockAdjustModal: ($, { designId }) => {
      const fallbackId =
        currentWorkspace($.queries.workspace, $.model).designs[0]?.design.id ??
        "";
      return $.evolve({
        statusBanner: Option.none(),
        finishedStockAdjustForm: {
          open: true,
          designId: designId ?? fallbackId,
          direction: "add",
          amount: "1",
          notes: "",
        },
      });
    },

    ClosedFinishedStockAdjustModal: ($) =>
      $.evolve({
        finishedStockAdjustForm: EMPTY_FINISHED_STOCK_ADJUST_FORM,
        statusBanner: Option.none(),
      }),

    SteppedFinishedStockAdjustAmount: ($, { delta }) => {
      const form = $.model.finishedStockAdjustForm;
      const current = Math.trunc(Number(form.amount));
      const base = Number.isFinite(current) && current >= 1 ? current : 1;
      const next = Math.max(1, base + delta);
      return $.evolve({
        finishedStockAdjustForm: { ...form, amount: String(next) },
      });
    },

    UpdatedFinishedStockAdjustField: ($, { field, value }) => {
      const form = $.model.finishedStockAdjustForm;
      if (field === "direction") {
        const direction = value === "remove" ? "remove" : "add";
        return $.evolve({
          finishedStockAdjustForm: { ...form, direction },
        });
      }
      return $.evolve({
        finishedStockAdjustForm: { ...form, [field]: value },
      });
    },

    SubmittedFinishedStockAdjust: ($) => {
      if ($.model.busy) return $.model;
      const form = $.model.finishedStockAdjustForm;
      const designId =
        form.designId ||
        currentWorkspace($.queries.workspace, $.model).designs[0]?.design.id ||
        "";
      if (!designId) {
        return $.evolve({
          statusBanner: failBanner("Elegí un modelo para ajustar su stock."),
        });
      }
      const amountOpt = parseStrictPositiveInt(form.amount);
      if (Option.isNone(amountOpt)) {
        return $.evolve({
          statusBanner: failBanner(
            "La cantidad debe ser un número entero mayor a 0."
          ),
        });
      }
      const deltaQty =
        form.direction === "remove" ? -amountOpt.value : amountOpt.value;
      return $.evolve({
        busy: true,
        statusBanner: Option.none(),
        ...CLEARED_CONFIRMATIONS,
      }).run(
        AdjustFinishedStockCommand.make({
          designId,
          deltaQty,
          notes: form.notes.trim(),
        }).pipe(Command.map((res) => mapMutation(res, "finishedStockAdjust")))
      );
    },

    CompletedMutation: ($, { ok, message, resetScope }) => {
      const scope = resetScope ?? "all";
      const statusBanner = ok ? okBanner(message) : failBanner(message);
      if (!ok) {
        return $.evolve({
          busy: false,
          ...CLEARED_CONFIRMATIONS,
          statusBanner,
        });
      }
      if (scope === "sell") {
        return $.evolve({
          busy: false,
          confirmingCancelCommissionId: null,
          confirmingVoidSaleId: null,
          confirmingVoidExpenseId: null,
          confirmingDeleteDesignPhoto: null,
          sellForm: EMPTY_SELL_FORM,
          statusBanner,
        });
      }
      if (scope === "finishedStockAdjust") {
        return $.evolve({
          busy: false,
          confirmingCancelCommissionId: null,
          confirmingVoidSaleId: null,
          confirmingVoidExpenseId: null,
          confirmingDeleteDesignPhoto: null,
          finishedStockAdjustForm: EMPTY_FINISHED_STOCK_ADJUST_FORM,
          statusBanner,
        });
      }
      if (scope === "localTransfer") {
        return $.evolve({
          busy: false,
          confirmingCancelCommissionId: null,
          confirmingVoidSaleId: null,
          confirmingVoidExpenseId: null,
          confirmingDeleteDesignPhoto: null,
          localTransferForm: EMPTY_LOCAL_TRANSFER_FORM,
          statusBanner,
        });
      }
      if (scope === "commission") {
        return $.evolve({
          batchPlanResult: null,
          olderBuilds: [],
          historyEnd: false,
          busy: false,
          confirmingCancelCommissionId: null,
          confirmingVoidSaleId: null,
          confirmingVoidExpenseId: null,
          confirmingDeleteDesignPhoto: null,
          commissionForm: EMPTY_COMMISSION_FORM,
          statusBanner,
        });
      }
      if (scope === "deleteMaterial") {
        const deletedMaterialId = $.model.materialDeleteForm.materialId;
        const prevDesignForm = $.model.designForm;
        let nextDesignForm = prevDesignForm;
        if (deletedMaterialId !== null) {
          const hasDeletedLine = prevDesignForm.recipeLines.some(
            (line) => line.materialId === deletedMaterialId
          );
          if (hasDeletedLine) {
            nextDesignForm = EMPTY_DESIGN_FORM;
          } else if (prevDesignForm.addMaterialId === deletedMaterialId) {
            nextDesignForm = {
              ...prevDesignForm,
              addMaterialId: "",
              addMaterialQuery: "",
              addMaterialOpen: false,
            };
          }
        }
        return $.evolve({
          busy: false,
          olderBuilds: [],
          historyEnd: false,
          batchPlanResult: null,
          materialForm: EMPTY_MATERIAL_FORM,
          materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
          materialDeleteForm: EMPTY_MATERIAL_DELETE_FORM,
          purchaseForm: EMPTY_PURCHASE_FORM,
          adjustmentForm: EMPTY_ADJUSTMENT_FORM,
          designForm: nextDesignForm,
          designEditForm: EMPTY_DESIGN_EDIT_FORM,
          recipeEditor: EMPTY_RECIPE_EDITOR,
          sellForm: EMPTY_SELL_FORM,
          finishedStockAdjustForm: EMPTY_FINISHED_STOCK_ADJUST_FORM,
          localTransferForm: EMPTY_LOCAL_TRANSFER_FORM,
          commissionForm: EMPTY_COMMISSION_FORM,
          expenseForm: EMPTY_EXPENSE_FORM,
          linkedMaterial: false,
          expandedMaterialActionsId: Option.none(),
          expandedHistoryMaterialId: null,
          expandedPriceHistory: [],
          confirmingCancelCommissionId: null,
          confirmingVoidSaleId: null,
          confirmingVoidExpenseId: null,
          confirmingDeleteDesignPhoto: null,
          expandedMovements: [],
          statusBanner,
        });
      }
      if (scope === "expense") {
        return $.evolve({
          busy: false,
          confirmingCancelCommissionId: null,
          confirmingVoidSaleId: null,
          confirmingVoidExpenseId: null,
          confirmingDeleteDesignPhoto: null,
          expenseForm: EMPTY_EXPENSE_FORM,
          statusBanner,
        });
      }
      return $.evolve({
        busy: false,
        olderBuilds: [],
        historyEnd: false,
        batchPlanResult: null,
        materialForm: EMPTY_MATERIAL_FORM,
        materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
        materialDeleteForm: EMPTY_MATERIAL_DELETE_FORM,
        purchaseForm: EMPTY_PURCHASE_FORM,
        adjustmentForm: EMPTY_ADJUSTMENT_FORM,
        designEditForm: EMPTY_DESIGN_EDIT_FORM,
        recipeEditor: EMPTY_RECIPE_EDITOR,
        sellForm: EMPTY_SELL_FORM,
        finishedStockAdjustForm: EMPTY_FINISHED_STOCK_ADJUST_FORM,
        localTransferForm: EMPTY_LOCAL_TRANSFER_FORM,
        commissionForm: EMPTY_COMMISSION_FORM,
        confirmingCancelCommissionId: null,
        confirmingVoidSaleId: null,
        confirmingVoidExpenseId: null,
        confirmingDeleteDesignPhoto: null,
        expenseForm: EMPTY_EXPENSE_FORM,
        statusBanner,
      });
    },
  },

  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) =>
      AppMessage.ChangedRoute({ route })
    ),
  ],

  head: ({ model }) => [
    HtmlHead.lang("es-AR"),
    HtmlHead.htmlData("data-theme", model.darkMode ? "dark" : "light"),
    Head.title(routeTitle(model.route)),
  ],

  view: (h, model) => {
    const items = navItems(model.route);
    const isLogin = AppRoute.match(model.route, {
      Home: () => false,
      Materials: () => false,
      Designs: () => false,
      Stock: () => false,
      Login: () => true,
      NotFound: () => false,
    });
    const workspace = resolveWorkspace(h.queries.workspace, model);
    const workspaceWaiting = AsyncResult.isWaiting(h.queries.workspace);
    const workspaceFailure = AsyncResult.isFailure(h.queries.workspace);
    const workspaceErrorMessage = normalizeUserErrorMessage(
      Option.getOrElse(
        AsyncResult.error(h.queries.workspace),
        () => COPY_ERRORS.connectionFailed
      )
    );
    const isStaleRefreshFailure =
      !isLogin && workspace !== null && workspaceFailure;
    const loadedViewModel: ViewModel | null =
      workspace === null
        ? null
        : {
            ...model,
            busy: model.busy || isStaleRefreshFailure,
            workspace,
            staleRefreshError: isStaleRefreshFailure
              ? workspaceErrorMessage
              : null,
            staleRefreshWaiting: workspaceWaiting,
          };
    const modalViewModel: ViewModel | null =
      workspace === null
        ? null
        : {
            ...model,
            workspace,
            staleRefreshError: isStaleRefreshFailure
              ? workspaceErrorMessage
              : null,
            staleRefreshWaiting: workspaceWaiting,
          };

    return h.div
      .class("min-h-screen bg-background pb-28 text-foreground sm:pb-12")
      .children(
        h.header
          .class(
            "sticky top-0 z-20 hidden border-b border-border bg-surface/95 px-6 py-3 backdrop-blur-sm sm:block"
          )
          .children(
            h.div
              .class(
                "mx-auto flex max-w-4xl items-center justify-between gap-3"
              )
              .children(
                h.div.class("flex items-center gap-3").children(
                  h.a
                    .attr("href", AppRoute.Home.href())
                    .class(
                      "flex items-center gap-2.5 font-semibold tracking-tight"
                    )
                    .children(
                      h.img
                        .attr("src", "/icons/icon-192.png")
                        .attr("alt", "Warehouse")
                        .class(
                          "h-8 w-8 rounded-xl border border-border object-cover"
                        ),
                      h.span.class("text-base").children("Warehouse")
                    ),

                  isLogin
                    ? null
                    : NavigationLinks(h, {
                        view: (navigationLinks) =>
                          navigationLinks
                            .root(
                              h.nav
                                .attr("aria-label", "Navegación principal")
                                .class("ml-3 hidden sm:block")
                            )
                            .children(
                              navigationLinks
                                .list(
                                  h.ul.class(
                                    "flex list-none items-center gap-1"
                                  )
                                )
                                .children(
                                  items.map(({ active, href, label }) =>
                                    navigationLinks
                                      .item(h.li.key(label))
                                      .children(
                                        navigationLinks
                                          .link({
                                            element: h.a
                                              .attr("href", href)
                                              .class(
                                                `rounded-xl px-3.5 py-2 text-sm font-medium transition ${
                                                  active
                                                    ? "bg-accent font-semibold text-primary-text"
                                                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                                }`
                                              ),
                                            active,
                                          })
                                          .children(label)
                                      )
                                  )
                                )
                            ),
                      })
                ),

                h.div.class("flex items-center gap-2.5").children(
                  Switch(h, {
                    props: {
                      checked: model.darkMode,
                      name: "theme",
                    },
                    onToggle: ({ checked }) =>
                      AppMessage.ToggledTheme({ darkMode: checked }),
                    view: (parts) =>
                      h.label
                        .class("flex cursor-pointer items-center gap-2 text-xs")
                        .children(
                          parts
                            .root(
                              h.button
                                .attr("aria-label", "Modo oscuro")
                                .class(
                                  "inline-flex h-6 w-10 items-center rounded-full border border-border bg-muted p-0.5 transition-colors data-[checked]:bg-primary"
                                )
                            )
                            .children(
                              parts.thumb(
                                h.span.class(
                                  "block h-4 w-4 rounded-full bg-surface shadow transition-transform data-[checked]:translate-x-4"
                                )
                              )
                            ),
                          h.span
                            .class("hidden text-muted-foreground sm:inline")
                            .children(model.darkMode ? "Oscuro" : "Claro")
                        ),
                  })
                )
              )
          ),

        h.main
          .class(
            "mx-auto max-w-4xl space-y-6 px-4 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-5 sm:px-6 sm:py-7"
          )
          .children(
            isStaleRefreshFailure
              ? renderStaleRefreshBanner(
                  h,
                  workspaceErrorMessage,
                  workspaceWaiting
                )
              : null,

            Option.match(model.statusBanner, {
              onNone: () => null,
              onSome: (banner) =>
                isStaleRefreshFailure && banner.tone !== "error"
                  ? null
                  : h.div
                      .class(
                        `flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-sm font-medium ${
                          banner.tone === "error"
                            ? "border-danger/40 bg-danger/10 text-danger"
                            : "border-success/40 bg-success/10 text-success"
                        }`
                      )
                      .children(
                        h.span.children(banner.message),
                        Button(h, {
                          props: {},
                          onPress: AppMessage.DismissedBanner(),
                        })
                          .class(
                            "min-h-8 shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold hover:bg-black/5"
                          )
                          .children("Cerrar")
                      ),
            }),

            Separator(h, { props: { orientation: "horizontal" } }).class(
              "sr-only"
            ),

            (() => {
              const renderUnloaded = () =>
                workspaceFailure
                  ? renderWorkspaceErrorView(
                      h,
                      workspaceErrorMessage,
                      workspaceWaiting
                    )
                  : renderWorkspaceLoadingSkeleton(h, model.route);

              return AppRoute.match(model.route, {
                Home: () =>
                  loadedViewModel === null
                    ? renderUnloaded()
                    : renderDashboardView(h, loadedViewModel),
                Materials: () =>
                  loadedViewModel === null
                    ? renderUnloaded()
                    : renderMaterialsView(h, loadedViewModel),
                Designs: () =>
                  loadedViewModel === null
                    ? renderUnloaded()
                    : renderDesignsView(h, loadedViewModel),
                Stock: () =>
                  loadedViewModel === null
                    ? renderUnloaded()
                    : renderStockView(h, loadedViewModel),
                Login: () => {
                  const loginUser = Option.getOrElse(
                    AsyncResult.value(h.queries.sessionUser),
                    () => workspace?.user ?? null
                  );
                  return renderLoginView(h, {
                    ...model,
                    workspace: { ...EMPTY_WORKSPACE, user: loginUser },
                  });
                },
                NotFound: () =>
                  h.section
                    .class("space-y-4 py-10 text-center")
                    .children(
                      h.h1
                        .class("text-2xl font-semibold")
                        .children("No encontramos esta pantalla"),
                      h.p
                        .class("mx-auto max-w-md text-sm text-muted-foreground")
                        .children(
                          "Puede que el enlace haya cambiado o que la dirección tenga un error. Volvé a tu taller desde acá:"
                        ),
                      h.div
                        .class(
                          "flex flex-wrap items-center justify-center gap-2 pt-1"
                        )
                        .children(
                          h.a
                            .attr("href", AppRoute.Home.href())
                            .class(
                              "inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-95"
                            )
                            .children("Ir a Hacer"),
                          h.a
                            .attr("href", AppRoute.Stock.href())
                            .class(
                              "inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 text-sm font-semibold text-foreground hover:bg-muted"
                            )
                            .children("Stock"),
                          h.a
                            .attr("href", AppRoute.Materials.href())
                            .class(
                              "inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 text-sm font-semibold text-foreground hover:bg-muted"
                            )
                            .children("Insumos"),
                          h.a
                            .attr("href", AppRoute.Designs.href())
                            .class(
                              "inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 text-sm font-semibold text-foreground hover:bg-muted"
                            )
                            .children("Modelos")
                        )
                    ),
              });
            })(),

            modalViewModel === null ? null : renderSellModal(h, modalViewModel),
            modalViewModel === null
              ? null
              : renderFinishedStockAdjustModal(h, modalViewModel),
            modalViewModel === null
              ? null
              : renderLocalTransferModal(h, modalViewModel),
            modalViewModel === null
              ? null
              : renderCommissionModal(h, modalViewModel),
            modalViewModel === null
              ? null
              : renderExpenseModal(h, modalViewModel)
          ),

        isLogin
          ? null
          : h.nav
              .attr("aria-label", "Navegación móvil")
              .class(
                "fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-border bg-surface/95 px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:hidden"
              )
              .children(
                ...items.map((item) =>
                  h.a
                    .attr("href", item.href)
                    .class(
                      `flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold transition ${
                        item.active
                          ? "bg-accent text-primary-text"
                          : "text-muted-foreground hover:text-foreground"
                      }`
                    )
                    .children(
                      renderNavIcon(h, item.key),
                      h.span.class("leading-tight").children(item.label)
                    )
                )
              )
      );
  },
});
