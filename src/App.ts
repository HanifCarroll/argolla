import { Command, Head, Router, Subscription } from "@effect/ui";
import {
  Button,
  Drawer,
  NavigationLinks,
  Separator,
  Switch,
} from "@effect/ui-kit";
import { Html, HtmlHead } from "@effect/ui/html";
import { Option, Schema, Stream } from "effect";

import {
  DESIGN_CATEGORIES,
  MATERIAL_CATEGORIES,
  MATERIAL_UNITS,
  type DesignCategory,
  type MaterialCategory,
  type MaterialUnit,
  toQtyMillis,
} from "./domain/types.ts";
import { AppRoute } from "./routes.ts";
import {
  ComputeBatchPlanCommand,
  CreateDesignCommand,
  CreateMaterialCommand,
  EMPTY_WORKSPACE,
  EstimateVisionCommand,
  LoadMaterialHistoryCommand,
  LoadWorkspaceCommand,
  LogBuildCommand,
  PreparePhotoFileCommand,
  RecordAdjustmentCommand,
  RecordPurchaseCommand,
  SaveRecipeCommand,
  SaveVisionBenchmarkCommand,
  SignOutCommand,
  VoidBuildCommand,
  type BatchPlanCommandResult,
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
  EMPTY_ADJUSTMENT_FORM,
  EMPTY_DESIGN_FORM,
  EMPTY_MATERIAL_FORM,
  EMPTY_PURCHASE_FORM,
  EMPTY_RECIPE_EDITOR,
  EMPTY_VISION_LAB,
  computeMaterialUnitCostMicros,
  formatInputQty,
  parseNonNegativeDecimal,
  parsePositiveDecimal,
  toCostMicrosChecked,
  toNonNegQtyMillisChecked,
  toQtyMillisChecked,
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
    Home: () => "What to Make — Clasp",
    Materials: () => "Materials — Clasp",
    Designs: () => "Designs & Recipes — Clasp",
    Vision: () => "Photo Check — Clasp",
    Login: () => "Sign In — Clasp",
    NotFound: () => "Page Not Found — Clasp",
  });

const navItems = (route: AppRoute) => [
  {
    key: "home" as const,
    label: "Make",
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
    label: "Materials",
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
    label: "Designs",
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
    label: "Photo Check",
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

const parseDesignCategory = (value: string): DesignCategory =>
  (DESIGN_CATEGORIES as ReadonlyArray<string>).includes(value)
    ? (value as DesignCategory)
    : "other";

const failBanner = (message: string) =>
  Option.some({ tone: "error" as const, message });

const okBanner = (message: string) =>
  Option.some({ tone: "success" as const, message });

export const App = Html.component({
  name: "ClaspApp",
  props: Schema.Struct({ route: AppRoute }),
  model: AppModel,
  message: AppMessage,
}).make({
  init: ($) => {
    const baseModel: AppModel = {
      route: $.props.route,
      darkMode: false,
      drawerOpen: false,
      loading: shouldLoadWorkspaceForRoute($.props.route),
      busy: false,
      workspace: EMPTY_WORKSPACE,
      statusBanner: Option.none(),
      buildQuantities: {},
      batchPlanOpen: false,
      batchTargets: {},
      batchPlanResult: null,
      materialSearch: "",
      materialLowStockOnly: false,
      materialForm: EMPTY_MATERIAL_FORM,
      purchaseForm: EMPTY_PURCHASE_FORM,
      adjustmentForm: EMPTY_ADJUSTMENT_FORM,
      expandedHistoryMaterialId: null,
      expandedPriceHistory: [],
      expandedMovements: [],
      designForm: EMPTY_DESIGN_FORM,
      recipeEditor: EMPTY_RECIPE_EDITOR,
      visionLab: EMPTY_VISION_LAB,
    };

    return baseModel;
  },

  update: {
    ChangedRoute: ($, { route }) =>
      shouldLoadWorkspaceForRoute(route)
        ? $.evolve({ route, drawerOpen: false, loading: true }).run(
            LoadWorkspaceCommand.make({}).pipe(Command.map(mapWorkspace))
          )
        : $.evolve({ route, drawerOpen: false }),

    ToggledTheme: ($, { darkMode }) => $.evolve({ darkMode }),

    SetDrawerOpen: ($, { open }) => $.evolve({ drawerOpen: open }),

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
              onNone: () => failBanner("Could not load your shop data."),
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
            "Enter at least 1 piece above to see your shopping list."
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
              onNone: () => failBanner("Could not create the shopping list."),
              onSome: failBanner,
            }),
          }),

    UpdatedMaterialSearch: ($, { value }) =>
      $.evolve({ materialSearch: value }),

    ToggledLowStockFilter: ($) =>
      $.evolve({ materialLowStockOnly: !$.model.materialLowStockOnly }),

    ToggledNewMaterialForm: ($) =>
      $.evolve({
        materialForm: {
          ...EMPTY_MATERIAL_FORM,
          open: !$.model.materialForm.open,
        },
      }),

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
        next = { ...prev, supplierName: value };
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

    SubmittedNewMaterial: ($) => {
      const f = $.model.materialForm;
      if (f.name.trim().length === 0 || f.supplierName.trim().length === 0) {
        return $.evolve({
          statusBanner: failBanner(
            "Enter what the supply is and where you buy it."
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
            "Stock count and low-stock reminder must be 0 or higher."
          ),
        });
      }
      if (Option.isNone(costOpt)) {
        return $.evolve({
          statusBanner: failBanner(
            f.costInputMode === "total"
              ? "Enter how much you have right now so Clasp can figure out the cost per unit."
              : "Enter a valid price (0 or higher)."
          ),
        });
      }

      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
        CreateMaterialCommand.make({
          name: f.name.trim(),
          category: f.category,
          supplierName: f.supplierName.trim(),
          supplierCode: f.supplierCode.trim(),
          unit: f.unit,
          stockQtyMillis: stockOpt.value,
          lowStockThresholdMillis: thresholdOpt.value,
          currentUnitCostMicros: costOpt.value,
          notes: f.notes.trim(),
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    OpenedPurchaseForm: ($, { materialId, supplierName }) =>
      $.evolve({
        purchaseForm: {
          ...EMPTY_PURCHASE_FORM,
          materialId,
          supplierName,
        },
        adjustmentForm: EMPTY_ADJUSTMENT_FORM,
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
            "Enter how many you bought and the total you paid."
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
        adjustmentForm: { ...EMPTY_ADJUSTMENT_FORM, materialId },
        purchaseForm: EMPTY_PURCHASE_FORM,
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
          statusBanner: failBanner("Enter how much to add or remove."),
        });
      }
      const signedDelta =
        f.direction === "remove" ? -amountOpt.value : amountOpt.value;
      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
        RecordAdjustmentCommand.make({
          materialId: f.materialId,
          deltaQtyMillis: toQtyMillis(signedDelta),
          notes: f.notes.trim() || "Counted by hand",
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
      return $.evolve({ busy: true }).run(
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
              onNone: () => failBanner("Could not load history right now."),
              onSome: failBanner,
            }),
          }),

    ToggledNewDesignForm: ($) =>
      $.evolve({
        designForm: {
          ...EMPTY_DESIGN_FORM,
          open: !$.model.designForm.open,
        },
      }),

    UpdatedNewDesignField: ($, { field, value }) => {
      const prev = $.model.designForm;
      let next = prev;
      if (field === "name") next = { ...prev, name: value };
      else if (field === "sku") next = { ...prev, sku: value };
      else if (field === "category")
        next = { ...prev, category: parseDesignCategory(value) };
      else if (field === "retailPrice") next = { ...prev, retailPrice: value };
      else if (field === "notes") next = { ...prev, notes: value };
      return $.evolve({ designForm: next });
    },

    SubmittedNewDesign: ($) => {
      const f = $.model.designForm;
      if (f.name.trim().length === 0) {
        return $.evolve({
          statusBanner: failBanner("Enter a name for this piece."),
        });
      }
      const retailStr = f.retailPrice.trim();
      let retailPriceMicros: number | null = null;
      if (retailStr.length > 0) {
        const retailOpt = toCostMicrosChecked(retailStr);
        if (Option.isNone(retailOpt)) {
          return $.evolve({
            statusBanner: failBanner(
              "Sell price must be a valid number (or leave it blank)."
            ),
          });
        }
        retailPriceMicros = retailOpt.value;
      }

      return $.evolve({ busy: true, statusBanner: Option.none() }).run(
        CreateDesignCommand.make({
          name: f.name.trim(),
          sku: f.sku.trim(),
          category: f.category,
          retailPriceMicros,
          notes: f.notes.trim(),
        }).pipe(Command.map((res) => mapMutation(res)))
      );
    },

    OpenedRecipeEditor: ($, { designId }) => {
      const found = $.model.workspace.designs.find(
        (d) => d.design.id === designId
      );
      const firstMaterialId = $.model.workspace.materials[0]?.id ?? "";
      return $.evolve({
        recipeEditor: {
          designId,
          lines: found
            ? found.recipe.map((l) => ({
                materialId: l.materialId,
                qty: formatInputQty(l.qtyPerUnitMillis),
                notes: l.notes,
              }))
            : [],
          addMaterialId: firstMaterialId,
          addQty: "1",
        },
      });
    },

    ClosedRecipeEditor: ($) => $.evolve({ recipeEditor: EMPTY_RECIPE_EDITOR }),

    UpdatedRecipeAddField: ($, { field, value }) => {
      const prev = $.model.recipeEditor;
      let next = prev;
      if (field === "addMaterialId") next = { ...prev, addMaterialId: value };
      else if (field === "addQty") next = { ...prev, addQty: value };
      return $.evolve({ recipeEditor: next });
    },

    AddedRecipeDraftLine: ($) => {
      const ed = $.model.recipeEditor;
      const matId =
        ed.addMaterialId || $.model.workspace.materials[0]?.id || "";
      if (!matId) return $.model;
      const qtyOpt = parsePositiveDecimal(ed.addQty);
      if (Option.isNone(qtyOpt)) {
        return $.evolve({
          statusBanner: failBanner("Enter an amount greater than 0."),
        });
      }
      if (ed.lines.some((l) => l.materialId === matId)) {
        return $.evolve({
          statusBanner: failBanner(
            "That supply is already listed above. Change its number right there."
          ),
        });
      }
      return $.evolve({
        recipeEditor: {
          ...ed,
          lines: [
            ...ed.lines,
            { materialId: matId, qty: ed.addQty, notes: "" },
          ],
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
              "Every supply in the recipe needs a number above 0."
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
        statusBanner: failBanner(`Please pick an image file (${reason}).`),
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
              onNone: () => failBanner("Could not load that photo."),
              onSome: failBanner,
            }),
          }),

    RequestedVisionEstimate: ($) => {
      const lab = $.model.visionLab;
      if (!lab.photoDataUrl || !lab.photoMimeType) {
        return $.evolve({
          statusBanner: failBanner("Take or pick a photo first."),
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
              failBanner("Could not read that photo. Try brighter lighting."),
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
                reasoning: "Not spotted in the photo",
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
          "Photo checked! Enter your real counts below to see how accurate AI was."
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
        (lab.customDesignName.trim() || "New Piece");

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
          statusBanner: failBanner("Check a photo first before saving."),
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
            notes: "Applied from Photo Check",
          });
        }
      }
      if (lines.length === 0) {
        return $.evolve({
          statusBanner: failBanner(
            "Match at least one supply with an amount above 0."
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
        purchaseForm: ok ? EMPTY_PURCHASE_FORM : $.model.purchaseForm,
        adjustmentForm: ok ? EMPTY_ADJUSTMENT_FORM : $.model.adjustmentForm,
        designForm: ok ? EMPTY_DESIGN_FORM : $.model.designForm,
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

    RequestedSignOut: ($) =>
      $.evolve({ busy: true }).run(
        SignOutCommand.make({}).pipe(
          Command.map((res) => mapMutation(res, false))
        )
      ),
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
    HtmlHead.lang("en"),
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
                  isLogin
                    ? null
                    : Drawer(h, {
                        key: "mobile-nav-drawer",
                        props: {
                          open: model.drawerOpen,
                          swipeDirection: "left",
                        },
                        onEmit: (event) => {
                          let msg: AppMessage | undefined;
                          if (event._tag === "RequestedOpen") {
                            msg = AppMessage.SetDrawerOpen({ open: true });
                          } else if (event._tag === "RequestedClose") {
                            msg = AppMessage.SetDrawerOpen({ open: false });
                          }
                          return msg;
                        },
                        view: (drawer) =>
                          h.div.class("sm:hidden").children(
                            drawer
                              .trigger(
                                h.button
                                  .attr("type", "button")
                                  .attr("aria-label", "Open menu")
                                  .class(
                                    "min-h-10 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted"
                                  )
                              )
                              .children("Menu"),
                            drawer.portal(h.div)?.children(
                              drawer.backdrop(
                                h.div.class("fixed inset-0 z-40 bg-black/40")
                              ),
                              drawer
                                .viewport(
                                  h.div.class("fixed inset-0 z-50 flex")
                                )
                                .children(
                                  drawer
                                    .popup(
                                      h.div.class(
                                        "flex h-full w-72 flex-col gap-4 border-r border-border bg-surface p-5 shadow-xl"
                                      )
                                    )
                                    .children(
                                      h.div
                                        .class(
                                          "flex items-center justify-between"
                                        )
                                        .children(
                                          drawer
                                            .title(
                                              h.h2.class("text-base font-bold")
                                            )
                                            .children("Clasp Shop"),
                                          drawer
                                            .close(
                                              h.button
                                                .attr("type", "button")
                                                .class(
                                                  "min-h-9 rounded-lg px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                                                )
                                            )
                                            .children("Done")
                                        ),
                                      h.nav
                                        .attr("aria-label", "Drawer navigation")
                                        .class("flex flex-col gap-1.5")
                                        .children(
                                          ...items.map((item) =>
                                            h.a
                                              .attr("href", item.href)
                                              .class(
                                                `flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-semibold ${
                                                  item.active
                                                    ? "bg-primary text-primary-foreground"
                                                    : "hover:bg-muted"
                                                }`
                                              )
                                              .children(
                                                renderNavIcon(h, item.key),
                                                h.span.children(item.label)
                                              )
                                          )
                                        ),
                                      h.div
                                        .class(
                                          "rounded-xl border border-border bg-muted/50 p-3.5 text-xs leading-relaxed text-muted-foreground"
                                        )
                                        .children(
                                          h.p
                                            .class(
                                              "font-semibold text-foreground"
                                            )
                                            .children("Add to your phone"),
                                          h.p
                                            .class("mt-1")
                                            .children(
                                              "In Chrome, tap the ⋮ menu in the top corner and tap Add to Home screen."
                                            )
                                        ),
                                      model.workspace.user
                                        ? h.div
                                            .class(
                                              "mt-auto space-y-2.5 border-t border-border pt-3"
                                            )
                                            .children(
                                              h.p
                                                .class(
                                                  "truncate text-xs text-muted-foreground"
                                                )
                                                .children(
                                                  `Signed in as ${model.workspace.user.email}`
                                                ),
                                              Button(h, {
                                                props: { disabled: model.busy },
                                                onPress:
                                                  AppMessage.RequestedSignOut(),
                                              })
                                                .class(
                                                  "min-h-10 w-full rounded-xl border border-border px-3 text-xs font-semibold hover:bg-muted"
                                                )
                                                .children("Sign Out")
                                            )
                                        : null
                                    )
                                )
                            )
                          ),
                      }),

                  h.a
                    .attr("href", AppRoute.Home.href())
                    .class(
                      "flex items-center gap-2 font-semibold tracking-tight"
                    )
                    .children(
                      h.span
                        .class(
                          "flex h-8 w-8 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground"
                        )
                        .children("C"),
                      h.span.class("text-base").children("Clasp")
                    ),

                  isLogin
                    ? null
                    : NavigationLinks(h, {
                        view: (navigationLinks) =>
                          navigationLinks
                            .root(
                              h.nav
                                .attr("aria-label", "Primary")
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
                                                    ? "bg-accent font-semibold text-foreground"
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
                                .attr("aria-label", "Toggle dark theme")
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
                            .children(model.darkMode ? "Dark" : "Light")
                        ),
                  }),

                  !isLogin && model.workspace.user
                    ? Button(h, {
                        props: { disabled: model.busy },
                        onPress: AppMessage.RequestedSignOut(),
                      })
                        .class(
                          "hidden min-h-9 rounded-xl border border-border px-3 text-xs font-medium hover:bg-muted sm:inline-flex sm:items-center"
                        )
                        .children("Sign Out")
                    : null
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
                      .children("OK")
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
                      .children("Page not found"),
                    h.p
                      .class("text-sm text-muted-foreground")
                      .children("That page does not exist."),
                    h.a
                      .attr("href", AppRoute.Home.href())
                      .class(
                        "inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
                      )
                      .children("Back to Make")
                  ),
            })
          ),

        isLogin
          ? null
          : h.nav
              .attr("aria-label", "Mobile navigation")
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
                          ? "bg-accent text-primary"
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
