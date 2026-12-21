import { Command, Head, Router, Subscription } from "@effect/ui";
import { Button, NavigationLinks, Separator, Switch } from "@effect/ui-kit";
import { Html, HtmlHead } from "@effect/ui/html";
import { Option, Schema, Stream } from "effect";

import {
  CUSTOM_DESIGN_CATEGORY_VALUE,
  CUSTOM_SUPPLIER_VALUE,
  MATERIAL_CATEGORIES,
  MATERIAL_UNITS,
  MAX_DESIGN_PHOTOS,
  type MaterialCategory,
  type MaterialUnit,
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
  EMPTY_WORKSPACE,
  EstimateVisionCommand,
  LoadMaterialHistoryCommand,
  LoadWorkspaceCommand,
  LogBuildCommand,
  PreparePhotoFileCommand,
  PreparePhotoFilesCommand,
  RecordAdjustmentCommand,
  RecordPurchaseCommand,
  SaveRecipeCommand,
  SaveVisionBenchmarkCommand,
  UpdateDesignCommand,
  UpdateMaterialCommand,
  VoidBuildCommand,
  type AddDesignTypeCommandResult,
  type AddSupplierCommandResult,
  type BatchPlanCommandResult,
  type CreateDesignCommandResult,
  type MaterialHistoryCommandResult,
  type PreparedPhotoResult,
  type SimpleMutationResult,
  type VisionEstimateCommandResult,
  type WorkspaceCommandResult,
} from "./services/ClaspClient.ts";
import { renderDashboardView } from "./ui/DashboardView.ts";
import { renderDesignsView } from "./ui/DesignsView.ts";
import {
  makeCameraIcon,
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
  EMPTY_MATERIAL_EDIT_FORM,
  EMPTY_MATERIAL_FORM,
  EMPTY_PURCHASE_FORM,
  EMPTY_RECIPE_EDITOR,
  formatMaterialOptionLabel,
  EMPTY_VISION_LAB,
  computeMaterialUnitCostMicros,
  formatInputMoney,
  formatInputQty,
  parseNonNegativeDecimal,
  parsePositiveDecimal,
  toCostMicrosChecked,
  toNonNegQtyMillisChecked,
  toQtyMillisChecked,
  type RecipeDraftLine,
} from "./ui/model.ts";
import { renderVisionView } from "./ui/VisionView.ts";

export { AppMessage, AppModel } from "./ui/model.ts";

const shouldLoadWorkspaceForRoute = (route: AppRoute): boolean =>
  AppRoute.match(route, {
    Home: () => true,
    Materials: () => true,
    Designs: () => true,
    Vision: () => true,
    Login: () => false,
    NotFound: () => false,
  });

const mapWorkspace = (res: WorkspaceCommandResult): AppMessage =>
  res.ok
    ? AppMessage.CompletedLoadWorkspace({
        ok: true,
        snapshot: res.snapshot,
        error: Option.none(),
      })
    : AppMessage.CompletedLoadWorkspace({
        ok: false,
        snapshot: null,
        error: Option.some(res.message),
      });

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

const mapMutation = (res: SimpleMutationResult, reload = true): AppMessage =>
  AppMessage.CompletedMutation({
    ok: res.ok,
    message: res.message,
    reload: res.ok && reload,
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
    return "Alguna foto pesa demasiado.";
  }
  if (reason === "too-many-files") {
    return `Podés subir hasta ${MAX_DESIGN_PHOTOS} fotos por modelo.`;
  }
  return `No pudimos cargar esa foto (${reason}).`;
};

const mapPreparedPhoto = (res: PreparedPhotoResult): AppMessage =>
  res.ok
    ? AppMessage.CompletedPreparePhoto({
        ok: true,
        fileName: res.fileName,
        mimeType: res.mimeType,
        imageBase64: res.imageBase64,
        error: Option.none(),
      })
    : AppMessage.CompletedPreparePhoto({
        ok: false,
        fileName: "",
        mimeType: "",
        imageBase64: "",
        error: Option.some(res.message),
      });

const mapVisionEstimate = (res: VisionEstimateCommandResult): AppMessage =>
  res.ok
    ? AppMessage.CompletedVisionEstimate({
        ok: true,
        estimate: res.estimate,
        error: Option.none(),
      })
    : AppMessage.CompletedVisionEstimate({
        ok: false,
        estimate: null,
        error: Option.some(res.message),
      });

const routeTitle = (route: AppRoute): string =>
  AppRoute.match(route, {
    Home: () => "Qué podés armar — Warehouse",
    Materials: () => "Insumos — Warehouse",
    Designs: () => "Modelos — Warehouse",
    Vision: () => "Foto IA — Warehouse",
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
      Materials: () => false,
      Designs: () => false,
      Vision: () => false,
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
      Materials: () => true,
      Designs: () => false,
      Vision: () => false,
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
      Materials: () => false,
      Designs: () => true,
      Vision: () => false,
      Login: () => false,
      NotFound: () => false,
    }),
  },
  {
    key: "vision" as const,
    label: "Foto IA",
    href: AppRoute.Vision.href(),
    active: AppRoute.match(route, {
      Home: () => false,
      Materials: () => false,
      Designs: () => false,
      Vision: () => true,
      Login: () => false,
      NotFound: () => false,
    }),
  },
];

const NAV_ICON_RENDERERS = {
  home: makeHomeIcon,
  materials: makeMaterialsIcon,
  designs: makeDesignsIcon,
  vision: makeCameraIcon,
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

export const App = Html.component({
  name: "ArgollaApp",
  props: Schema.Struct({ route: AppRoute }),
  model: AppModel,
  message: AppMessage,
}).make({
  init: ($) => {
    const baseModel: AppModel = {
      route: $.props.route,
      darkMode: false,
      loading: shouldLoadWorkspaceForRoute($.props.route),
      busy: false,
      workspace: EMPTY_WORKSPACE,
      statusBanner: Option.none(),
      buildQuantities: {},
      batchPlanOpen: false,
      batchTargets: {},
      batchPlanResult: null,
      materialSearch: "",
      materialGroupMode: "category",
      materialGroupOpen: {},
      expandedMaterialActionsId: Option.none(),
      materialForm: EMPTY_MATERIAL_FORM,
      materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
      confirmDeleteMaterialId: null,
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
      visionLab: EMPTY_VISION_LAB,
    };

    return baseModel;
  },

  update: {
    ChangedRoute: ($, { route }) =>
      shouldLoadWorkspaceForRoute(route)
        ? $.evolve({ route, loading: true }).run(
            LoadWorkspaceCommand.make({}).pipe(Command.map(mapWorkspace))
          )
        : $.evolve({ route }),

    ToggledTheme: ($, { darkMode }) => $.evolve({ darkMode }),

    DismissedBanner: ($) => $.evolve({ statusBanner: Option.none() }),

    RequestedLoadWorkspace: ($) =>
      $.evolve({ loading: true }).run(
        LoadWorkspaceCommand.make({}).pipe(Command.map(mapWorkspace))
      ),

    CompletedLoadWorkspace: ($, { ok, snapshot, error }) =>
      ok && snapshot
        ? $.evolve({
            loading: false,
            workspace: snapshot,
          })
        : $.evolve({
            loading: false,
            statusBanner: Option.match(error, {
              onNone: () =>
                failBanner("No pudimos cargar los datos de tu taller."),
              onSome: failBanner,
            }),
          }),

    UpdatedBuildQty: ($, { designId, value }) =>
      $.evolve({
        buildQuantities: { ...$.model.buildQuantities, [designId]: value },
      }),

    SteppedBuildQty: ($, { designId, delta }) => {
      const forecast = $.model.workspace.forecasts.find(
        (f) => f.designId === designId
      );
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
        : $.evolve({ busy: true, statusBanner: Option.none() }).run(
            LogBuildCommand.make({
              designId,
              quantityBuilt,
              notes: "",
            }).pipe(Command.map((res) => mapMutation(res)))
          ),

    RequestedVoidBuild: ($, { buildId }) =>
      $.model.busy
        ? $.model
        : $.evolve({ busy: true, statusBanner: Option.none() }).run(
            VoidBuildCommand.make({ buildId }).pipe(
              Command.map((res) => mapMutation(res))
            )
          ),

    ToggledBatchPlanner: ($) =>
      $.evolve({ batchPlanOpen: !$.model.batchPlanOpen }),

    UpdatedBatchTarget: ($, { designId, value }) =>
      $.evolve({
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
      return $.evolve({ busy: true }).run(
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
              onNone: () =>
                failBanner("No pudimos calcular la lista de compras."),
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
          expandedMaterialActionsId: Option.none(),
          confirmDeleteMaterialId:
            $.model.confirmDeleteMaterialId === materialId
              ? null
              : $.model.confirmDeleteMaterialId,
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
        confirmDeleteMaterialId: null,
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
        confirmDeleteMaterialId: null,
      });
    },

    DuplicatedMaterial: ($, { materialId }) => {
      if (
        $.model.materialForm.open &&
        $.model.materialForm.anchorMaterialId === materialId
      ) {
        return $.evolve({ materialForm: EMPTY_MATERIAL_FORM });
      }
      const found = $.model.workspace.materials.find(
        (m) => m.id === materialId
      );
      if (!found) return $.model;
      return $.evolve({
        expandedMaterialActionsId: Option.some(found.id),
        materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
        confirmDeleteMaterialId: null,
        purchaseForm: EMPTY_PURCHASE_FORM,
        adjustmentForm: EMPTY_ADJUSTMENT_FORM,
        materialForm: {
          open: true,
          anchorMaterialId: found.id,
          name: `${found.name} (copia)`,
          category: found.category,
          supplierName: matchCanonicalSupplier(
            found.supplierName,
            $.model.workspace.suppliers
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

    PickedNewMaterialPhoto: ($, { file }) =>
      $.evolve({
        materialForm: { ...$.model.materialForm, preparingPhoto: true },
        statusBanner: Option.none(),
      }).run(
        PreparePhotoFileCommand.make({ file }).pipe(
          Command.map((res) =>
            res.ok
              ? AppMessage.CompletedPrepareNewMaterialPhoto({
                  ok: true,
                  fileName: res.fileName,
                  mimeType: res.mimeType,
                  imageBase64: res.imageBase64,
                  error: Option.none(),
                })
              : AppMessage.CompletedPrepareNewMaterialPhoto({
                  ok: false,
                  fileName: "",
                  mimeType: "",
                  imageBase64: "",
                  error: Option.some(res.message),
                })
          )
        )
      ),

    RejectedMaterialPhoto: ($, { reason }) =>
      $.evolve({ statusBanner: failBanner(rejectPhotoMessage(reason)) }),

    CompletedPrepareNewMaterialPhoto: (
      $,
      { ok, fileName, mimeType, imageBase64, error }
    ) => {
      if (!ok) {
        return $.evolve({
          materialForm: { ...$.model.materialForm, preparingPhoto: false },
          statusBanner: Option.match(error, {
            onNone: () =>
              failBanner("No pudimos leer esa foto. Probá con JPG o PNG."),
            onSome: failBanner,
          }),
        });
      }
      return $.evolve({
        materialForm: {
          ...$.model.materialForm,
          preparingPhoto: false,
          copyPhotoFromMaterialId: null,
          copyPhotoPreviewUrl: null,
          photo: {
            id: `mat-draft-${fileName}`,
            fileName,
            mimeType,
            dataUrl: `data:${mimeType};base64,${imageBase64}`,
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
          materialForm: {
            ...$.model.materialForm,
            savingCustomSupplier: false,
          },
          statusBanner: failBanner(message),
        });
      }
      return $.evolve({
        workspace: {
          ...$.model.workspace,
          suppliers: [...suppliers],
        },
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
        confirmDeleteMaterialId:
          $.model.confirmDeleteMaterialId === materialId ? null : materialId,
        purchaseForm: EMPTY_PURCHASE_FORM,
        adjustmentForm: EMPTY_ADJUSTMENT_FORM,
        materialEditForm: EMPTY_MATERIAL_EDIT_FORM,
        materialForm:
          $.model.materialForm.anchorMaterialId === null
            ? $.model.materialForm
            : EMPTY_MATERIAL_FORM,
      }),

    CancelledDeleteMaterial: ($) => $.evolve({ confirmDeleteMaterialId: null }),

    ConfirmedDeleteMaterial: ($, { materialId }) =>
      $.evolve({
        busy: true,
        confirmDeleteMaterialId: null,
        expandedMaterialActionsId: Option.none(),
        statusBanner: Option.none(),
      }).run(
        DeleteMaterialCommand.make({ materialId }).pipe(
          Command.map((res) => mapMutation(res))
        )
      ),

    SubmittedNewMaterial: ($) => {
      const f = $.model.materialForm;
      if (f.preparingPhoto || f.savingCustomSupplier) {
        return $.evolve({
          statusBanner: failBanner("Esperá un segundo antes de guardar."),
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

      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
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
      const found = $.model.workspace.materials.find(
        (m) => m.id === materialId
      );
      if (!found) return $.model;
      return $.evolve({
        expandedMaterialActionsId: Option.some(found.id),
        confirmDeleteMaterialId: null,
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
            $.model.workspace.suppliers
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

    PickedEditMaterialPhoto: ($, { file }) =>
      $.evolve({
        materialEditForm: {
          ...$.model.materialEditForm,
          preparingPhoto: true,
        },
        statusBanner: Option.none(),
      }).run(
        PreparePhotoFileCommand.make({ file }).pipe(
          Command.map((res) =>
            res.ok
              ? AppMessage.CompletedPrepareEditMaterialPhoto({
                  ok: true,
                  fileName: res.fileName,
                  mimeType: res.mimeType,
                  imageBase64: res.imageBase64,
                  error: Option.none(),
                })
              : AppMessage.CompletedPrepareEditMaterialPhoto({
                  ok: false,
                  fileName: "",
                  mimeType: "",
                  imageBase64: "",
                  error: Option.some(res.message),
                })
          )
        )
      ),

    CompletedPrepareEditMaterialPhoto: (
      $,
      { ok, fileName, mimeType, imageBase64, error }
    ) => {
      if (!ok) {
        return $.evolve({
          materialEditForm: {
            ...$.model.materialEditForm,
            preparingPhoto: false,
          },
          statusBanner: Option.match(error, {
            onNone: () =>
              failBanner("No pudimos leer esa foto. Probá con JPG o PNG."),
            onSome: failBanner,
          }),
        });
      }
      return $.evolve({
        materialEditForm: {
          ...$.model.materialEditForm,
          preparingPhoto: false,
          removeExistingPhoto: false,
          newPhoto: {
            id: `mat-edit-${fileName}`,
            fileName,
            mimeType,
            dataUrl: `data:${mimeType};base64,${imageBase64}`,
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
        },
      }),

    SubmittedEditMaterial: ($) => {
      const f = $.model.materialEditForm;
      if (!f.materialId) return $.model;
      if (f.preparingPhoto) {
        return $.evolve({
          statusBanner: failBanner("Esperá un segundo antes de guardar."),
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

      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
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
        confirmDeleteMaterialId: null,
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
      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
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
        confirmDeleteMaterialId: null,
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
      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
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
              onNone: () => failBanner("No pudimos cargar el historial ahora."),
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
        return $.evolve({ designForm: EMPTY_DESIGN_FORM });
      }
      const found = $.model.workspace.designs.find(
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
        $.model.workspace.materials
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
          designForm: { ...$.model.designForm, savingCustomType: false },
          statusBanner: failBanner(message),
        });
      }
      return $.evolve({
        workspace: {
          ...$.model.workspace,
          customDesignTypes: [...customDesignTypes],
        },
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
      const target = $.model.workspace.designs.find(
        (d) => d.design.id === designId
      );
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
      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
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
          statusBanner: failBanner(
            failedCount > 0
              ? "No pudimos leer esas fotos. Probá con JPG o PNG."
              : "Elegí al menos una foto."
          ),
        });
      }
      return $.evolve({ busy: true }).run(
        AddDesignPhotosCommand.make({
          designId,
          photos: photos.map((p) => ({
            mimeType: p.mimeType,
            dataBase64: p.dataUrl,
          })),
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    RequestedDeleteDesignPhoto: ($, { designId, photoId }) =>
      $.evolve({ busy: true, statusBanner: Option.none() }).run(
        DeleteDesignPhotoCommand.make({ designId, photoId }).pipe(
          Command.map((res) => mapMutation(res))
        )
      ),

    SubmittedNewDesign: ($) => {
      const f = $.model.designForm;
      if (f.preparingPhotos || f.savingCustomType) {
        return $.evolve({
          statusBanner: failBanner("Esperá un segundo antes de guardar."),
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

      const parsedRecipe: Array<{
        readonly materialId: string;
        readonly qtyPerUnitMillis: number;
        readonly notes: string;
      }> = [];
      for (const line of f.recipeLines) {
        const qtyOpt = toQtyMillisChecked(line.qty);
        if (Option.isNone(qtyOpt)) {
          return $.evolve({
            statusBanner: failBanner(
              "Cada material necesita una cantidad mayor a 0."
            ),
          });
        }
        parsedRecipe.push({
          materialId: line.materialId,
          qtyPerUnitMillis: qtyOpt.value,
          notes: line.notes,
        });
      }

      const pendingMatId = f.addMaterialId.trim();
      const pendingQtyRaw = f.addQty.trim();
      if (pendingMatId.length > 0 || pendingQtyRaw.length > 0) {
        if (pendingMatId.length === 0) {
          return $.evolve({
            statusBanner: failBanner(
              "Elegí un insumo de la lista para esa cantidad (o dejala vacía)."
            ),
          });
        }
        if (parsedRecipe.some((line) => line.materialId === pendingMatId)) {
          return $.evolve({
            statusBanner: failBanner(
              "Ese insumo ya está en la lista. Cambiale el número ahí arriba."
            ),
          });
        }
        const pendingQtyOpt = toQtyMillisChecked(pendingQtyRaw);
        if (Option.isNone(pendingQtyOpt)) {
          return $.evolve({
            statusBanner: failBanner(
              "Ingresá una cantidad mayor a 0 para el insumo elegido (o limpialo antes de guardar)."
            ),
          });
        }
        parsedRecipe.push({
          materialId: pendingMatId,
          qtyPerUnitMillis: pendingQtyOpt.value,
          notes: "",
        });
      }

      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
        CreateDesignCommand.make({
          name: f.name.trim(),
          sku: f.sku.trim(),
          category: resolvedCategory,
          wholesalePriceMicros,
          retailPriceMicros,
          notes: f.notes.trim(),
          recipe: parsedRecipe,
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
      const otherDesigns = $.model.workspace.designs.filter(
        (entry) => entry.design.id !== design.design.id
      );
      return $.evolve({
        busy: false,
        workspace: {
          ...$.model.workspace,
          designs: [design, ...otherDesigns],
        },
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
      }).run(LoadWorkspaceCommand.make({}).pipe(Command.map(mapWorkspace)));
    },

    OpenedDesignEditor: ($, { designId }) => {
      const found = $.model.workspace.designs.find(
        (d) => d.design.id === designId
      );
      if (!found) return $.model;
      return $.evolve({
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

      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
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
      const found = $.model.workspace.designs.find(
        (d) => d.design.id === designId
      );
      return $.evolve({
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
        const selected = $.model.workspace.materials.find(
          (m) => m.id === value
        );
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
        $.model.workspace.materials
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
      const parsedLines: Array<{
        readonly materialId: string;
        readonly qtyPerUnitMillis: number;
        readonly notes: string;
      }> = [];
      for (const l of ed.lines) {
        const qtyOpt = toQtyMillisChecked(l.qty);
        if (Option.isNone(qtyOpt)) {
          return $.evolve({
            statusBanner: failBanner(
              "Cada material necesita una cantidad mayor a 0."
            ),
          });
        }
        parsedLines.push({
          materialId: l.materialId,
          qtyPerUnitMillis: qtyOpt.value,
          notes: l.notes,
        });
      }
      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
        SaveRecipeCommand.make({
          designId: ed.designId,
          lines: parsedLines,
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    SelectedVisionDesign: ($, { designId }) =>
      $.evolve({
        visionLab: {
          ...$.model.visionLab,
          selectedDesignId: designId,
          lines: [],
        },
      }),

    UpdatedVisionCustomName: ($, { value }) =>
      $.evolve({
        visionLab: { ...$.model.visionLab, customDesignName: value },
      }),

    UpdatedVisionNotes: ($, { value }) =>
      $.evolve({
        visionLab: { ...$.model.visionLab, benchmarkNotes: value },
      }),

    PickedVisionPhoto: ($, { file }) =>
      $.evolve({ statusBanner: Option.none() }).run(
        PreparePhotoFileCommand.make({ file }).pipe(
          Command.map(mapPreparedPhoto)
        )
      ),

    RejectedVisionPhoto: ($, { reason }) =>
      $.evolve({
        statusBanner: failBanner(`Elegí un archivo de foto (${reason}).`),
      }),

    CompletedPreparePhoto: (
      $,
      { ok, fileName, mimeType, imageBase64, error }
    ) =>
      ok
        ? $.evolve({
            visionLab: {
              ...$.model.visionLab,
              photoName: fileName,
              photoMimeType: mimeType,
              photoDataUrl: imageBase64,
            },
          })
        : $.evolve({
            statusBanner: Option.match(error, {
              onNone: () => failBanner("No pudimos cargar esa foto."),
              onSome: failBanner,
            }),
          }),

    RequestedVisionEstimate: ($) => {
      const lab = $.model.visionLab;
      if (!lab.photoDataUrl || !lab.photoMimeType) {
        return $.evolve({
          statusBanner: failBanner("Sacá o elegí una foto primero."),
        });
      }
      return $.evolve({
        visionLab: { ...lab, estimating: true },
        statusBanner: Option.none(),
      }).run(
        EstimateVisionCommand.make({
          imageBase64: lab.photoDataUrl,
          mimeType: lab.photoMimeType,
          designId: lab.selectedDesignId || null,
        }).pipe(Command.map(mapVisionEstimate))
      );
    },

    CompletedVisionEstimate: ($, { ok, estimate, error }) => {
      const lab = $.model.visionLab;
      if (!ok || !estimate) {
        return $.evolve({
          visionLab: { ...lab, estimating: false },
          statusBanner: Option.match(error, {
            onNone: () =>
              failBanner("No pudimos analizar esa foto. Probá con mejor luz."),
            onSome: failBanner,
          }),
        });
      }

      const selectedDesign = $.model.workspace.designs.find(
        (d) => d.design.id === lab.selectedDesignId
      );
      const actualByMaterial = new Map<string, number>();
      if (selectedDesign) {
        for (const r of selectedDesign.recipe) {
          actualByMaterial.set(r.materialId, r.qtyPerUnitMillis);
        }
      }
      const materialsById = new Map(
        $.model.workspace.materials.map((m) => [m.id, m])
      );

      const seenMaterials = new Set<string>();
      const draftLines = estimate.lines.map((line) => {
        if (line.materialId) seenMaterials.add(line.materialId);
        const actualMillis = line.materialId
          ? (actualByMaterial.get(line.materialId) ?? 0)
          : 0;
        return {
          materialId: line.materialId,
          materialName: line.materialName,
          unit: line.unit,
          estimatedQtyMillis: line.estimatedQtyMillis,
          actualQtyInput: actualMillis > 0 ? formatInputQty(actualMillis) : "0",
          confidence: line.confidence,
          reasoning: line.reasoning,
        };
      });

      if (selectedDesign) {
        for (const r of selectedDesign.recipe) {
          if (!seenMaterials.has(r.materialId)) {
            const mat = materialsById.get(r.materialId);
            if (mat) {
              draftLines.push({
                materialId: mat.id,
                materialName: mat.name,
                unit: mat.unit,
                estimatedQtyMillis: 0,
                actualQtyInput: formatInputQty(r.qtyPerUnitMillis),
                confidence: 0,
                reasoning: "No se distinguió en la foto",
              });
            }
          }
        }
      }

      return $.evolve({
        visionLab: {
          ...lab,
          estimating: false,
          provider: estimate.provider,
          model: estimate.model,
          estimateNotes: estimate.notes,
          lines: draftLines,
        },
        statusBanner: okBanner(
          "¡Foto analizada! Revisá las cantidades reales abajo."
        ),
      });
    },

    UpdatedVisionActualQty: ($, { index, value }) =>
      $.evolve({
        visionLab: {
          ...$.model.visionLab,
          lines: $.model.visionLab.lines.map((line, i) =>
            i === index ? { ...line, actualQtyInput: value } : line
          ),
        },
      }),

    RequestedSaveVisionBenchmark: ($) => {
      const lab = $.model.visionLab;
      const selectedDesign = $.model.workspace.designs.find(
        (d) => d.design.id === lab.selectedDesignId
      );
      const designName =
        selectedDesign?.design.name ??
        (lab.customDesignName.trim() || "Pieza nueva");

      const lines = lab.lines.map((line) => {
        const parsed = parseNonNegativeDecimal(line.actualQtyInput);
        return {
          materialId: line.materialId,
          materialName: line.materialName,
          unit: line.unit,
          estimatedQtyMillis: line.estimatedQtyMillis,
          actualQtyMillis: Option.isSome(parsed)
            ? toQtyMillis(parsed.value)
            : 0,
          confidence: line.confidence,
          reasoning: line.reasoning,
        };
      });

      if (lines.length === 0) {
        return $.evolve({
          statusBanner: failBanner("Primero analizá una foto para guardar."),
        });
      }

      return $.evolve({
        busy: true,
        visionLab: { ...lab, savingBenchmark: true },
      }).run(
        SaveVisionBenchmarkCommand.make({
          designId: selectedDesign ? selectedDesign.design.id : null,
          designName,
          provider: lab.provider,
          model: lab.model || "unknown",
          notes: lab.benchmarkNotes.trim(),
          lines,
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    RequestedApplyVisionToRecipe: ($) => {
      const lab = $.model.visionLab;
      if (!lab.selectedDesignId) return $.model;
      const lines: Array<{
        readonly materialId: string;
        readonly qtyPerUnitMillis: number;
        readonly notes: string;
      }> = [];
      for (const l of lab.lines) {
        if (!l.materialId) continue;
        const parsed = parsePositiveDecimal(l.actualQtyInput);
        const qtyMillis = Option.isSome(parsed)
          ? toQtyMillis(parsed.value)
          : l.estimatedQtyMillis;
        if (qtyMillis > 0) {
          lines.push({
            materialId: l.materialId,
            qtyPerUnitMillis: qtyMillis,
            notes: "Cargado desde Foto IA",
          });
        }
      }
      if (lines.length === 0) {
        return $.evolve({
          statusBanner: failBanner(
            "Tiene que haber al menos un insumo del taller con cantidad mayor a 0."
          ),
        });
      }
      return $.evolve({ busy: true }).run(
        SaveRecipeCommand.make({
          designId: lab.selectedDesignId,
          lines,
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    CompletedMutation: ($, { ok, message, reload }) => {
      const baseNext = $.evolve({
        busy: false,
        materialForm: ok ? EMPTY_MATERIAL_FORM : $.model.materialForm,
        materialEditForm: ok
          ? EMPTY_MATERIAL_EDIT_FORM
          : $.model.materialEditForm,
        confirmDeleteMaterialId: ok ? null : $.model.confirmDeleteMaterialId,
        purchaseForm: ok ? EMPTY_PURCHASE_FORM : $.model.purchaseForm,
        adjustmentForm: ok ? EMPTY_ADJUSTMENT_FORM : $.model.adjustmentForm,
        designForm: ok ? EMPTY_DESIGN_FORM : $.model.designForm,
        designEditForm: ok ? EMPTY_DESIGN_EDIT_FORM : $.model.designEditForm,
        recipeEditor: ok ? EMPTY_RECIPE_EDITOR : $.model.recipeEditor,
        visionLab: { ...$.model.visionLab, savingBenchmark: false },
        statusBanner: ok ? okBanner(message) : failBanner(message),
      });

      return reload
        ? baseNext.run(
            LoadWorkspaceCommand.make({}).pipe(Command.map(mapWorkspace))
          )
        : baseNext;
    },
  },

  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) =>
      AppMessage.ChangedRoute({ route })
    ),
    shouldLoadWorkspaceForRoute(model.route)
      ? Subscription.make(
          "initial-workspace-load",
          Stream.succeed(AppMessage.RequestedLoadWorkspace())
        )
      : false,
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
      Vision: () => false,
      Login: () => true,
      NotFound: () => false,
    });

    return h.div
      .class("min-h-screen bg-background pb-28 text-foreground sm:pb-12")
      .children(
        h.header
          .class(
            "sticky top-0 z-20 border-b border-border bg-surface/95 px-4 py-3 backdrop-blur-sm sm:px-6"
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
                                .attr("aria-label", "Cambiar tema oscuro")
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
          .class("mx-auto max-w-4xl space-y-6 px-4 py-5 sm:px-6 sm:py-7")
          .children(
            Option.match(model.statusBanner, {
              onNone: () => null,
              onSome: (banner) =>
                h.div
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

            AppRoute.match(model.route, {
              Home: () => renderDashboardView(h, model),
              Materials: () => renderMaterialsView(h, model),
              Designs: () => renderDesignsView(h, model),
              Vision: () => renderVisionView(h, model),
              Login: () => renderLoginView(h, model),
              NotFound: () =>
                h.section
                  .class("space-y-3 py-10 text-center")
                  .children(
                    h.h1
                      .class("text-2xl font-semibold")
                      .children("Página no encontrada"),
                    h.p
                      .class("text-sm text-muted-foreground")
                      .children("Esa pantalla no existe."),
                    h.a
                      .attr("href", AppRoute.Home.href())
                      .class(
                        "inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
                      )
                      .children("Volver a Hacer")
                  ),
            })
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
