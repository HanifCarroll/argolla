// @vitest-environment happy-dom
import { Router } from "@effect/ui";
import { BrowserRouter, HtmlHydrate } from "@effect/ui/html";
import { HtmlLocator, HtmlPlay, ssr } from "@effect/ui/html/testing";
import { Locator, Story, TestHost } from "@effect/ui/testing";
import { Effect, Fiber, Layer, Option, Stream } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "vitest";

import { App, AppMessage } from "../../src/App.ts";
import { toCostMicros, toQtyMillis } from "../../src/domain/types.ts";
import { AppRoute } from "../../src/routes.ts";
import { injectRuntimeIntoHtml } from "../../src/server/html-runtime.ts";
import { EFFECT_UI_CSP } from "../../src/server/security.ts";
import {
  ClaspClient,
  ClaspCommandsLayer,
  EMPTY_WORKSPACE,
  LoadSalesCommand,
  LoadWorkspaceCommand,
} from "../../src/services/ClaspClient.ts";
import {
  filterDesigns,
  filterMaterials,
  groupDesignsByCategory,
  groupMaterials,
} from "../../src/ui/catalog.ts";
import {
  createInitialMobileHeaderScrollState,
  createMobileHeaderScrollStream,
  type MobileHeaderScrollChange,
  stepMobileHeaderScroll,
} from "../../src/ui/mobileHeaderScroll.ts";
import {
  computeMaterialUnitCostMicros,
  filterRecipeMaterials,
} from "../../src/ui/model.ts";

const pearl = {
  id: "mat-pearl",
  name: "Perla de río 6 mm",
  category: "pearl" as const,
  supplierName: "Once Perlas",
  supplierCode: "PRL-06",
  unit: "pcs" as const,
  stockQtyMillis: toQtyMillis(84),
  lowStockThresholdMillis: toQtyMillis(20),
  currentUnitCostMicros: toCostMicros(150),
  currency: "ARS",
  notes: "Tira de aprox. 45 perlas blanco mate.",
  photoUrl: "/api/material-photos/mph-pearl-1",
  createdAt: "2026-12-13T00:00:00.000Z",
  updatedAt: "2026-12-13T00:00:00.000Z",
  archivedAt: null,
};

const sampleForecast = {
  designId: "des-1",
  designName: "Collar Perla Clásico",
  sku: "COL-PRL-01",
  category: "necklace" as const,
  coverPhotoUrl: null,
  recipeLineCount: 1,
  canBuild: 2,
  finishedStockQty: 0,
  unitCostMicros: toCostMicros(6300),
  wholesalePriceMicros: toCostMicros(18_000),
  retailPriceMicros: toCostMicros(28_000),
  wholesaleMarginPct: 65,
  grossMarginPct: 77.5,
  bottleneckMaterialNames: ["Perla de río 6 mm"],
  lines: [],
};

const makeTestCommands = () =>
  ClaspCommandsLayer.pipe(
    Layer.provide(
      ClaspClient.testLayer({
        suppliers: ["Once Perlas", "Libertad Fornituras"],
        materials: [pearl],
        forecasts: [sampleForecast],
        designs: [
          {
            design: {
              id: "des-1",
              name: "Collar Perla Clásico",
              sku: "COL-PRL-01",
              category: "necklace",
              wholesalePriceMicros: toCostMicros(18_000),
              retailPriceMicros: toCostMicros(28_000),
              finishedStockQty: 0,
              notes: "Se puede usar largo o con doble vuelta.",
              createdAt: "2026-12-13T00:00:00.000Z",
              updatedAt: "2026-12-13T00:00:00.000Z",
              archivedAt: null,
            },
            recipe: [
              {
                designId: "des-1",
                materialId: "mat-pearl",
                qtyPerUnitMillis: toQtyMillis(42),
                notes: "",
              },
            ],
            photos: [],
            unitCostMicros: toCostMicros(6300),
            canBuild: 2,
          },
        ],
      })
    )
  );

describe("Warehouse UI and PWA runtime", () => {
  it("tracks theme, stepper, total-cost mode with Argentine comma, adjust direction, and routes in Story", async () => {
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Home() });
        expect(story.model.darkMode).toBeFalsy();
        story.send(AppMessage.ToggledTheme({ darkMode: true }));
        expect(story.model.darkMode).toBeTruthy();
        story.send(AppMessage.ToggledBatchPlanner());
        expect(story.model.batchPlanOpen).toBeTruthy();

        story.send(AppMessage.SteppedBuildQty({ designId: "des-1", delta: 1 }));
        expect(story.model.buildQuantities["des-1"]).toBe("2");
        story.send(
          AppMessage.SteppedBuildQty({ designId: "des-1", delta: -1 })
        );
        expect(story.model.buildQuantities["des-1"]).toBe("1");

        story.send(AppMessage.ToggledNewMaterialForm());
        story.send(
          AppMessage.UpdatedNewMaterialField({
            field: "stockQty",
            value: "100",
          })
        );
        story.send(
          AppMessage.UpdatedNewMaterialField({
            field: "packTotalCost",
            value: "15000,50",
          })
        );
        const unitCostOpt = computeMaterialUnitCostMicros(
          story.model.materialForm
        );
        expect(Option.isSome(unitCostOpt)).toBeTruthy();
        expect(Option.getOrElse(unitCostOpt, () => 0)).toBe(
          toCostMicros(150.005)
        );

        story.send(AppMessage.SetMaterialCostMode({ mode: "unit" }));
        expect(story.model.materialForm.costInputMode).toBe("unit");

        story.send(
          AppMessage.OpenedAdjustmentForm({ materialId: "mat-pearl" })
        );
        expect(story.model.adjustmentForm.direction).toBe("remove");
        story.send(AppMessage.SetAdjustmentDirection({ direction: "add" }));
        expect(story.model.adjustmentForm.direction).toBe("add");

        story.send(AppMessage.ChangedRoute({ route: AppRoute.Stock() }));
        expect(story.model.route._tag).toBe("Stock");
      }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: "/" })))
    );
  });

  it("renders Hacer, Stock, Insumos, Modelos, and Ingresar via HtmlPlay and SSR", async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play
          .expect(HtmlLocator.role("heading", { name: "Qué podés armar" }))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Lista de compras" })
        );
        yield* play
          .expect(
            HtmlLocator.role("heading", {
              name: "Lista de compras para reponer",
            })
          )
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/" }),
            TestHost.layer(),
            TestClock.layer(),
            makeTestCommands()
          )
        )
      )
    );

    // Verify Salir is not rendered in the authenticated header
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play
          .expect(HtmlLocator.role("button", { name: "Salir" }))
          .toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/" }),
            TestHost.layer(),
            TestClock.layer(),
            makeTestCommands()
          )
        )
      )
    );

    const routesToCheck = [
      {
        url: "/",
        serverText: "Qué podés armar",
      },
      {
        url: "/materials",
        serverText: "Insumos",
      },
      {
        url: "/designs",
        serverText: "Modelos",
      },
      {
        url: "/stock",
        serverText: "Stock y ventas",
      },
      {
        url: "/login",
        serverText: "Continuar con Google",
      },
    ];

    const ssrChecks = await Promise.all(
      routesToCheck.map(async (check) => {
        const rendered = await Effect.runPromise(
          ssr(App, Router.props(AppRoute), { budget: "300 millis" }).pipe(
            Effect.scoped,
            Effect.provide(
              Layer.mergeAll(
                Router.memory({ routes: AppRoute, url: check.url }),
                TestHost.layer(),
                TestClock.layer(),
                makeTestCommands()
              )
            )
          )
        );
        return {
          rendered,
          serverText: check.serverText,
        };
      })
    );
    for (const item of ssrChecks) {
      expect(item.rendered.html).toContain(item.serverText);
      expect(item.rendered.html).toContain("ds-header");
      expect(item.rendered.html).toContain('data-mobile-hidden="false"');
      expect(item.rendered.adopted.length).toBeGreaterThan(0);
    }
  });

  it("does not intercept Google Sign-In link with BrowserRouter NotFound", async () => {
    window.history.replaceState(null, "", "/login");
    document.body.innerHTML = '<div id="app"></div>';
    const container = document.querySelector("#app");
    if (!container) throw new Error("Expected #app container");

    const unauthCommands = ClaspCommandsLayer.pipe(
      Layer.provide(ClaspClient.testLayer({ user: null }))
    );

    const rendered = await Effect.runPromise(
      ssr(App, Router.props(AppRoute), { budget: "300 millis" }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/login" }),
            TestHost.layer(),
            TestClock.layer(),
            unauthCommands
          )
        )
      )
    );
    container.innerHTML = rendered.html;

    const hydrateLayer = HtmlHydrate.hydrate(
      App,
      Router.props(AppRoute),
      container,
      rendered.state
    ).pipe(
      Layer.provide(
        Layer.mergeAll(
          BrowserRouter.layer({ routes: AppRoute, window }),
          unauthCommands
        )
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.yieldNow;
        const anchor = container.querySelector('a[href="/auth/google"]');
        expect(anchor).not.toBeNull();
        expect(anchor?.getAttribute("target")).toBe("_top");

        const clickEvent = new window.MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
        });
        anchor?.dispatchEvent(clickEvent);
        yield* Effect.yieldNow;
        yield* Effect.yieldNow;

        expect(clickEvent.defaultPrevented).toBeFalsy();
        expect(window.location.pathname).toBe("/auth/google");
        expect(container.textContent).toContain(
          "Te damos la bienvenida a Warehouse"
        );
        expect(container.textContent).not.toContain("Página no encontrada");
      }).pipe(Effect.scoped, Effect.provide(hydrateLayer))
    );

    container.remove();
    window.history.replaceState(null, "", "/");
  });

  it("supports multiple photos and persistent custom types on Nuevo modelo", async () => {
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Designs() });
        story.send(AppMessage.ToggledNewDesignForm());
        expect(story.model.designForm.open).toBeTruthy();

        story.send(
          AppMessage.UpdatedNewDesignField({
            field: "name",
            value: "Choker Luna",
          })
        );
        story.send(
          AppMessage.CompletedPrepareDesignPhotos({
            photos: [
              {
                id: "p1",
                fileName: "a.jpg",
                mimeType: "image/jpeg",
                dataUrl: "data:image/jpeg;base64,dGVzdA==",
              },
              {
                id: "p2",
                fileName: "b.png",
                mimeType: "image/png",
                dataUrl: "data:image/png;base64,dGVzdA==",
              },
            ],
            failedCount: 0,
          })
        );
        story.send(
          AppMessage.CompletedPrepareDesignPhotos({
            photos: [
              {
                id: "p3",
                fileName: "c.webp",
                mimeType: "image/webp",
                dataUrl: "data:image/webp;base64,dGVzdA==",
              },
            ],
            failedCount: 0,
          })
        );
        expect(story.model.designForm.photos).toHaveLength(3);

        story.send(AppMessage.RemovedDraftDesignPhoto({ photoId: "p2" }));
        expect(story.model.designForm.photos.map((p) => p.id)).toEqual([
          "p1",
          "p3",
        ]);

        story.send(
          AppMessage.UpdatedNewDesignField({
            field: "category",
            value: "__custom__",
          })
        );
        story.send(
          AppMessage.UpdatedNewDesignField({
            field: "customCategory",
            value: "Choker",
          })
        );
        story.send(
          AppMessage.CompletedAddDesignType({
            ok: true,
            name: "Choker",
            customDesignTypes: ["Choker"],
            message: "Tipo «Choker» guardado en la lista.",
          })
        );

        expect(story.model.workspace.customDesignTypes).toEqual(["Choker"]);
        expect(story.model.designForm.category).toBe("Choker");
        expect(story.model.designForm.open).toBeTruthy();
        expect(story.model.designForm.name).toBe("Choker Luna");
        expect(story.model.designForm.photos).toHaveLength(2);
      }).pipe(
        Effect.provide(Router.memory({ routes: AppRoute, url: "/designs" }))
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("button", { name: "+ Nuevo" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sacar o elegir fotos" }))
          .toExist();
        yield* play.change(
          HtmlLocator.role("combobox", { name: "Tipo" }),
          "__custom__"
        );
        yield* play
          .expect(
            HtmlLocator.role("textbox", { name: "Nombre del nuevo tipo" })
          )
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Agregar" }))
          .toExist();
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", {
              name: "Venta a local ($, opcional)",
            })
          )
          .toExist();
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", {
              name: "Venta directa ($, opcional)",
            })
          )
          .toExist();
        yield* play
          .expect(HtmlLocator.role("textbox", { name: "Notas (opcional)" }))
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            makeTestCommands()
          )
        )
      )
    );
  });

  it("tracks three prices and notes on new and edited designs", async () => {
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Designs() });
        story.send(AppMessage.ToggledNewDesignForm());
        story.send(
          AppMessage.UpdatedNewDesignField({
            field: "name",
            value: "Collar Brisa",
          })
        );
        story.send(
          AppMessage.UpdatedNewDesignField({
            field: "wholesalePrice",
            value: "18000",
          })
        );
        story.send(
          AppMessage.UpdatedNewDesignField({
            field: "retailPrice",
            value: "28000",
          })
        );
        story.send(
          AppMessage.UpdatedNewDesignField({
            field: "notes",
            value: "Largo regulable con doble cierre.",
          })
        );
        expect(story.model.designForm.wholesalePrice).toBe("18000");
        expect(story.model.designForm.retailPrice).toBe("28000");
        expect(story.model.designForm.notes).toBe(
          "Largo regulable con doble cierre."
        );
      }).pipe(
        Effect.provide(Router.memory({ routes: AppRoute, url: "/designs" }))
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Collar Perla Clásico/u })
        );
        yield* play
          .expect(Locator.text("Se puede usar largo o con doble vuelta."))
          .toExist();
        yield* play.expect(Locator.text("$18.000")).toExist();
        yield* play.expect(Locator.text("$28.000")).toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Editar modelo" })
        );
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", {
              name: "Venta a local ($, opcional)",
            })
          )
          .toHaveValue("18000");
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", {
              name: "Venta directa ($, opcional)",
            })
          )
          .toHaveValue("28000");
        yield* play
          .expect(HtmlLocator.role("textbox", { name: "Notas (opcional)" }))
          .toHaveValue("Se puede usar largo o con doble vuelta.");
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar cambios" }))
          .toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Cancelar" }));
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            makeTestCommands()
          )
        )
      )
    );
  });

  it("supports material editing, duplicating, photos, notes, and strand unit", async () => {
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Materials() });
        story.send(AppMessage.ToggledNewMaterialForm());
        story.send(
          AppMessage.UpdatedNewMaterialField({
            field: "unit",
            value: "strand",
          })
        );
        story.send(
          AppMessage.UpdatedNewMaterialField({
            field: "notes",
            value: "Perlas de agua dulce por tira.",
          })
        );
        story.send(
          AppMessage.CompletedPrepareNewMaterialPhoto({
            ok: true,
            fileName: "perlas.png",
            mimeType: "image/png",
            imageBase64: "dGVzdA==",
            error: Option.none(),
          })
        );
        expect(story.model.materialForm.unit).toBe("strand");
        expect(story.model.materialForm.notes).toBe(
          "Perlas de agua dulce por tira."
        );
        expect(story.model.materialForm.photo?.mimeType).toBe("image/png");
      }).pipe(
        Effect.provide(Router.memory({ routes: AppRoute, url: "/materials" }))
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play
          .expect(Locator.text("Tira de aprox. 45 perlas blanco mate."))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Editar" }))
          .toBeAbsent();
        yield* play.click(HtmlLocator.role("button", { name: "Acciones" }));

        yield* play.click(HtmlLocator.role("button", { name: "Editar" }));
        yield* play
          .expect(HtmlLocator.role("textbox", { name: "Notas (opcional)" }))
          .toHaveValue("Tira de aprox. 45 perlas blanco mate.");
        yield* play
          .expect(HtmlLocator.role("combobox", { name: "¿Cómo se mide?" }))
          .toHaveValue("pcs");
        yield* play.change(
          HtmlLocator.role("combobox", { name: "¿Cómo se mide?" }),
          "strand"
        );
        yield* play
          .expect(HtmlLocator.role("combobox", { name: "¿Cómo se mide?" }))
          .toHaveValue("strand");
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar cambios" }))
          .toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Cancelar" }));

        yield* play.click(HtmlLocator.role("button", { name: "Duplicar" }));
        yield* play
          .expect(HtmlLocator.role("textbox", { name: "¿Qué es?" }))
          .toHaveValue("Perla de río 6 mm (copia)");
        yield* play
          .expect(HtmlLocator.role("textbox", { name: "Notas (opcional)" }))
          .toHaveValue("Tira de aprox. 45 perlas blanco mate.");
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar copia" }))
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            makeTestCommands()
          )
        )
      )
    );
  });

  it("keeps recipe add inputs blank and supports supplier dropdown and material deletion UI", async () => {
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Designs() });
        story.send(
          AppMessage.CompletedLoadWorkspace({
            ok: true,
            snapshot: {
              user: null,
              serverNowIso: "2026-12-26T15:00:00.000Z",
              materials: [pearl],
              designs: [],
              customDesignTypes: [],
              suppliers: ["Once Perlas"],
              forecasts: [],
              lowStockMaterials: [],
              recentBuilds: [],
              sales: [],

              salesHasMore: false,

              salesMonthlyRollups: [],

              salesDesignTotals: [],
            },
            error: Option.none(),
          })
        );
        story.send(AppMessage.OpenedRecipeEditor({ designId: "des-1" }));
        expect(story.model.recipeEditor.addMaterialId).toBe("");
        expect(story.model.recipeEditor.addQty).toBe("");

        story.send(
          AppMessage.UpdatedRecipeAddField({
            field: "addMaterialId",
            value: "mat-pearl",
          })
        );
        story.send(
          AppMessage.UpdatedRecipeAddField({ field: "addQty", value: "12" })
        );
        story.send(AppMessage.AddedRecipeDraftLine());
        expect(story.model.recipeEditor.lines).toHaveLength(1);
        expect(story.model.recipeEditor.addMaterialId).toBe("");
        expect(story.model.recipeEditor.addQty).toBe("");
      }).pipe(
        Effect.provide(Router.memory({ routes: AppRoute, url: "/designs" }))
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play
          .expect(HtmlLocator.role("combobox", { name: "¿Dónde lo comprás?" }))
          .toHaveValue("");
        yield* play.change(
          HtmlLocator.role("combobox", { name: "¿Dónde lo comprás?" }),
          "__custom__"
        );
        yield* play
          .expect(
            HtmlLocator.role("textbox", { name: "Nombre del nuevo local" })
          )
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Agregar" }))
          .toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Cerrar" }));

        yield* play
          .expect(HtmlLocator.role("button", { name: "Eliminar" }))
          .toBeAbsent();
        yield* play.click(HtmlLocator.role("button", { name: "Acciones" }));
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sí, eliminar" }))
          .toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Cancelar" }));
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            makeTestCommands()
          )
        )
      )
    );
  });

  it("filters recipe materials accent-insensitively and supports inline combobox picking", async () => {
    const jumpRing = {
      id: "mat-ring",
      name: "Argolla dorada 6 mm",
      category: "finding" as const,
      supplierName: "Libertad Fornituras",
      supplierCode: "ARG-06",
      unit: "pcs" as const,
      stockQtyMillis: toQtyMillis(120),
      lowStockThresholdMillis: toQtyMillis(30),
      currentUnitCostMicros: toCostMicros(45),
      currency: "ARS",
      notes: "Acero quirúrgico baño oro.",
      photoUrl: null,
      createdAt: "2026-12-13T00:00:00.000Z",
      updatedAt: "2026-12-13T00:00:00.000Z",
      archivedAt: null,
    };

    expect(
      filterRecipeMaterials([pearl, jumpRing], "perla rio").map((m) => m.id)
    ).toEqual(["mat-pearl"]);
    expect(
      filterRecipeMaterials([pearl, jumpRing], "arg-06").map((m) => m.id)
    ).toEqual(["mat-ring"]);
    expect(
      filterRecipeMaterials([pearl, jumpRing], "libertad oro").map((m) => m.id)
    ).toEqual(["mat-ring"]);
    expect(filterRecipeMaterials([pearl, jumpRing], "zzzz")).toEqual([]);

    const twoMaterialCommands = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once Perlas", "Libertad Fornituras"],
          materials: [pearl, jumpRing],
          forecasts: [sampleForecast],
          designs: [
            {
              design: {
                id: "des-1",
                name: "Collar Perla Clásico",
                sku: "COL-PRL-01",
                category: "necklace",
                wholesalePriceMicros: toCostMicros(18_000),
                retailPriceMicros: toCostMicros(28_000),
                finishedStockQty: 0,
                notes: "Se puede usar largo o con doble vuelta.",
                createdAt: "2026-12-13T00:00:00.000Z",
                updatedAt: "2026-12-13T00:00:00.000Z",
                archivedAt: null,
              },
              recipe: [
                {
                  designId: "des-1",
                  materialId: "mat-pearl",
                  qtyPerUnitMillis: toQtyMillis(42),
                  notes: "",
                },
              ],
              photos: [],
              unitCostMicros: toCostMicros(6300),
              canBuild: 2,
            },
          ],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Collar Perla Clásico/u })
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Editar materiales" })
        );

        const combobox = HtmlLocator.role("combobox", {
          name: "Insumo para agregar",
        });
        yield* play.expect(combobox).toHaveValue("");

        yield* play.type(combobox, "arg-06");
        yield* play
          .expect(HtmlLocator.role("option", { name: /Argolla dorada 6 mm/u }))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("option", { name: /Perla de río 6 mm/u }))
          .toBeAbsent();

        yield* play.click(
          HtmlLocator.role("option", { name: /Argolla dorada 6 mm/u })
        );
        yield* play.expect(combobox).toHaveValue("Argolla dorada 6 mm (u.)");

        yield* play.type(combobox, "zzzz");
        yield* play
          .expect(Locator.text("No encontramos insumos con ese texto."))
          .toExist();
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play
          .expect(Locator.text("Elegí un insumo de la lista."))
          .toExist();

        yield* play.click(
          HtmlLocator.role("button", { name: "Limpiar insumo" })
        );
        yield* play.type(combobox, "argolla");
        yield* play.click(
          HtmlLocator.role("option", { name: /Argolla dorada 6 mm/u })
        );
        yield* play.type(
          HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" }),
          "4"
        );
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play.expect(combobox).toHaveValue("");
        yield* play.expect(Locator.text("Argolla dorada 6 mm (u.)")).toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            twoMaterialCommands
          )
        )
      )
    );
  });

  it("duplicates designs inline with editable recipe lines and leaves photos blank", async () => {
    const strandMaterial = {
      ...pearl,
      id: "mat-strand",
      name: "Tira cristal 4 mm",
      unit: "strand" as const,
      stockQtyMillis: toQtyMillis(1),
      currentUnitCostMicros: toCostMicros(8000),
    };
    const designWithPhoto = {
      design: {
        id: "des-1",
        name: "Collar Perla Clásico",
        sku: "COL-PRL-01",
        category: "necklace" as const,
        wholesalePriceMicros: toCostMicros(18_000),
        retailPriceMicros: toCostMicros(28_000),
        finishedStockQty: 0,
        notes: "Se puede usar largo o con doble vuelta.",
        createdAt: "2026-12-13T00:00:00.000Z",
        updatedAt: "2026-12-13T00:00:00.000Z",
        archivedAt: null,
      },
      recipe: [
        {
          designId: "des-1",
          materialId: "mat-pearl",
          qtyPerUnitMillis: toQtyMillis(42),
          notes: "",
        },
        {
          designId: "des-1",
          materialId: "mat-strand",
          qtyPerUnitMillis: 125,
          notes: "",
        },
      ],
      photos: [
        {
          id: "dph-1",
          designId: "des-1",
          mimeType: "image/jpeg",
          sortOrder: 0,
          url: "/api/design-photos/dph-1",
          createdAt: "2026-12-13T00:00:00.000Z",
        },
      ],
      unitCostMicros: toCostMicros(6300),
      canBuild: 2,
    };

    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Designs() });
        story.send(
          AppMessage.CompletedLoadWorkspace({
            ok: true,
            snapshot: {
              user: null,
              serverNowIso: "2026-12-26T15:00:00.000Z",
              materials: [pearl, strandMaterial],
              designs: [designWithPhoto],
              customDesignTypes: [],
              suppliers: ["Once Perlas"],
              forecasts: [sampleForecast],
              lowStockMaterials: [],
              recentBuilds: [],
              sales: [],

              salesHasMore: false,

              salesMonthlyRollups: [],

              salesDesignTotals: [],
            },
            error: Option.none(),
          })
        );

        story.send(AppMessage.DuplicatedDesign({ designId: "des-1" }));
        expect(story.model.designForm.open).toBeTruthy();
        expect(story.model.designForm.anchorDesignId).toBe("des-1");
        expect(story.model.designForm.name).toBe(
          "Collar Perla Clásico (copia)"
        );
        expect(story.model.designForm.wholesalePrice).toBe("18000");
        expect(story.model.designForm.retailPrice).toBe("28000");
        expect(story.model.designForm.photos).toEqual([]);
        expect(story.model.designForm.recipeLines).toEqual([
          { materialId: "mat-pearl", qty: "42", notes: "" },
          { materialId: "mat-strand", qty: "0.125", notes: "" },
        ]);

        story.send(
          AppMessage.UpdatedNewDesignRecipeLineQty({
            materialId: "mat-pearl",
            value: "20",
          })
        );
        expect(story.model.designForm.recipeLines[0]?.qty).toBe("20");

        story.send(
          AppMessage.RemovedNewDesignRecipeLine({ materialId: "mat-pearl" })
        );
        expect(story.model.designForm.recipeLines).toEqual([
          { materialId: "mat-strand", qty: "0.125", notes: "" },
        ]);
      }).pipe(
        Effect.provide(Router.memory({ routes: AppRoute, url: "/designs" }))
      )
    );

    const commandsWithPhoto = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once Perlas"],
          materials: [pearl, strandMaterial],
          forecasts: [sampleForecast],
          designs: [designWithPhoto],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Collar Perla Clásico/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Duplicar" }));
        yield* play.expect(Locator.text("Duplicar modelo")).toExist();
        yield* play
          .expect(HtmlLocator.role("textbox", { name: "Nombre del modelo" }))
          .toHaveValue("Collar Perla Clásico (copia)");
        // Photos stay blank on duplicate
        yield* play.expect(Locator.text("0/8")).toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sacar o elegir fotos" }))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Quitar foto copiada 1" }))
          .toBeAbsent();
        // Pre-filled recipe is directly editable and preserves 3-decimal thousandths (0.125)
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", {
              name: "Cantidad de Perla de río 6 mm",
            })
          )
          .toHaveValue("42");
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", {
              name: "Cantidad de Tira cristal 4 mm",
            })
          )
          .toHaveValue("0.125");

        // Saving the duplicate opens the newly created copy with exact 0.125 qty and no photo
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar copia" })
        );
        yield* play
          .expect(
            HtmlLocator.role("heading", {
              name: "Collar Perla Clásico (copia)",
            })
          )
          .toExist();
        yield* play
          .expect(
            HtmlLocator.role("button", {
              name: /Eliminar foto 1 de Collar Perla Clásico \(copia\)/u,
            })
          )
          .toBeAbsent();
        yield* play.expect(Locator.text("42 u. · Perla de río 6 mm")).toExist();
        // 42*150 ($6.300) + 0.125*8000 ($1.000) = $7.300 (0.13 would be $7.340)
        yield* play.expect(Locator.text("$7.300")).toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            commandsWithPhoto
          )
        )
      )
    );
  });

  it("creates a model and its insumos in one continuous flow without returning to select it", async () => {
    const jumpRing = {
      id: "mat-ring",
      name: "Argolla dorada 6 mm",
      category: "finding" as const,
      supplierName: "Libertad Fornituras",
      supplierCode: "ARG-06",
      unit: "pcs" as const,
      stockQtyMillis: toQtyMillis(120),
      lowStockThresholdMillis: toQtyMillis(30),
      currentUnitCostMicros: toCostMicros(45),
      currency: "ARS",
      notes: "Acero quirúrgico baño oro.",
      photoUrl: null,
      createdAt: "2026-12-13T00:00:00.000Z",
      updatedAt: "2026-12-13T00:00:00.000Z",
      archivedAt: null,
    };

    const twoMaterialCommands = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once Perlas", "Libertad Fornituras"],
          materials: [pearl, jumpRing],
          forecasts: [sampleForecast],
          designs: [],
        })
      )
    );

    // Flow A: add insumos directly inside Nuevo modelo (including a pending filled row) and save once
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("button", { name: "+ Nuevo" }));
        yield* play.type(
          HtmlLocator.role("textbox", { name: "Nombre del modelo" }),
          "Collar Brisa"
        );

        const combobox = HtmlLocator.role("combobox", {
          name: "Insumo para agregar",
        });
        yield* play.type(combobox, "perla");
        yield* play.click(
          HtmlLocator.role("option", { name: /Perla de río 6 mm/u })
        );
        yield* play.type(
          HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" }),
          "10"
        );
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play.expect(Locator.text("Costo: $1.500")).toExist();

        // Also select a second insumo + qty — cost preview includes it before saving
        yield* play.type(combobox, "argolla");
        yield* play.click(
          HtmlLocator.role("option", { name: /Argolla dorada 6 mm/u })
        );
        yield* play.type(
          HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" }),
          "2"
        );
        yield* play.expect(Locator.text("Costo: $1.590")).toExist();

        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar modelo" })
        );

        // Lands directly on the new model detail view with both insumos saved and cost computed
        yield* play
          .expect(HtmlLocator.role("heading", { name: "Collar Brisa" }))
          .toExist();
        yield* play.expect(Locator.text("10 u. · Perla de río 6 mm")).toExist();
        yield* play
          .expect(Locator.text("2 u. · Argolla dorada 6 mm"))
          .toExist();
        yield* play.expect(Locator.text("$1.590")).toExist();
        yield* play.expect(Locator.text("Podés armar 8")).toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            twoMaterialCommands
          )
        )
      )
    );

    // Flow B: saving a new model without insumos opens its detail view with the recipe editor already open
    const emptyCommands = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once Perlas"],
          materials: [pearl],
          forecasts: [],
          designs: [],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("button", { name: "+ Nuevo" }));
        yield* play.type(
          HtmlLocator.role("textbox", { name: "Nombre del modelo" }),
          "Pulsera Sol"
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar modelo" })
        );

        // Immediately on Pulsera Sol detail with recipe editor open and ready
        yield* play
          .expect(HtmlLocator.role("heading", { name: "Pulsera Sol" }))
          .toExist();
        const detailCombobox = HtmlLocator.role("combobox", {
          name: "Insumo para agregar",
        });
        yield* play.expect(detailCombobox).toExist();

        // Picking a material + qty and pressing Guardar materiales directly includes the pending row
        yield* play.type(detailCombobox, "perla");
        yield* play.click(
          HtmlLocator.role("option", { name: /Perla de río 6 mm/u })
        );
        yield* play.type(
          HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" }),
          "5"
        );
        yield* play.expect(Locator.text("Costo: $750")).toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar materiales" })
        );
        yield* play.expect(Locator.text("5 u. · Perla de río 6 mm")).toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            emptyCommands
          )
        )
      )
    );

    // Flow C: half-filled pending insumo input warns instead of silently dropping on save
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Designs() });
        story.send(AppMessage.ToggledNewDesignForm());
        story.send(
          AppMessage.UpdatedNewDesignField({
            field: "name",
            value: "Aros Mar",
          })
        );
        story.send(
          AppMessage.PickedNewDesignMaterial({
            materialId: Option.some("mat-pearl"),
          })
        );
        story.send(AppMessage.SubmittedNewDesign());
        expect(story.model.busy).toBeFalsy();
        expect(Option.isSome(story.model.statusBanner)).toBeTruthy();
        expect(story.model.designForm.open).toBeTruthy();

        // Unrelated mutation success (such as creating a first Material) preserves unfinished designForm draft
        story.send(
          AppMessage.CompletedMutation({
            ok: true,
            message: "Insumo «Perla» guardado.",
            reload: false,
          })
        );
        expect(story.model.designForm.open).toBeTruthy();
        expect(story.model.designForm.name).toBe("Aros Mar");
      }).pipe(
        Effect.provide(Router.memory({ routes: AppRoute, url: "/designs" }))
      )
    );
  });

  it("groups Insumos by type, supplier, and low stock with always-visible notes and toggleable action buttons", async () => {
    const chain = {
      ...pearl,
      id: "mat-chain",
      name: "Cadena Rolo Dorada",
      category: "chain" as const,
      supplierName: "Once",
      supplierCode: "C12",
      unit: "cm" as const,
      stockQtyMillis: toQtyMillis(120),
      lowStockThresholdMillis: toQtyMillis(30),
      currentUnitCostMicros: toCostMicros(180),
      notes: "Baño dorado brillante.",
      photoUrl: null,
    };
    const lowPearl = {
      ...pearl,
      id: "mat-pearl-low",
      name: "Perla Barroca 8mm",
      category: "pearl" as const,
      supplierName: "Casa Perla",
      supplierCode: "P08",
      stockQtyMillis: toQtyMillis(4),
      lowStockThresholdMillis: toQtyMillis(10),
      notes: "Tira de 40 cm con brillo natural.",
    };
    const clasp = {
      ...pearl,
      id: "mat-clasp",
      name: "Broche Langosta 12mm",
      category: "clasp" as const,
      supplierName: "Once",
      supplierCode: "B04",
      stockQtyMillis: toQtyMillis(45),
      lowStockThresholdMillis: toQtyMillis(10),
      notes: "Acero quirúrgico.",
      photoUrl: null,
    };

    const byType = groupMaterials([chain, lowPearl, clasp], "category", [
      "Once",
      "Casa Perla",
    ]);
    expect(byType.map((g) => g.label)).toEqual([
      "Cadenas",
      "Perlas y cuentas",
      "Broches y argollas",
    ]);
    expect(byType[1]?.lowStockCount).toBe(1);

    const bySupplier = groupMaterials([chain, lowPearl, clasp], "supplier", [
      "Once",
      "Casa Perla",
    ]);
    expect(bySupplier.map((g) => g.label)).toEqual(["Once", "Casa Perla"]);
    expect(bySupplier[0]?.items).toHaveLength(2);

    const lowOnly = filterMaterials([chain, lowPearl, clasp], "", "low_stock");
    expect(lowOnly.map((m) => m.id)).toEqual(["mat-pearl-low"]);

    const groupedCommands = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once", "Casa Perla"],
          materials: [chain, lowPearl, clasp],
          forecasts: [],
          designs: [],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        // First 2 groups open by default; 3rd group collapsed
        yield* play.expect(Locator.text("Baño dorado brillante.")).toExist();
        yield* play
          .expect(Locator.text("Tira de 40 cm con brillo natural."))
          .toExist();
        yield* play.expect(Locator.text("Broche Langosta 12mm")).toBeAbsent();

        // Action buttons stay hidden until Acciones is pressed
        yield* play
          .expect(HtmlLocator.role("button", { name: "+ Compré más" }))
          .toBeAbsent();
        yield* play.click(
          HtmlLocator.role("button", { name: /Broches y argollas/u })
        );
        yield* play.expect(Locator.text("Broche Langosta 12mm")).toExist();
        yield* play.expect(Locator.text("Acero quirúrgico.")).toExist();

        // Switch to Stock bajo segment
        yield* play.click(HtmlLocator.role("tab", { name: "Stock bajo (1)" }));
        yield* play.expect(Locator.text("Perla Barroca 8mm")).toExist();
        yield* play.expect(Locator.text("Cadena Rolo Dorada")).toBeAbsent();

        // Reveal actions on the low-stock item, then hide again
        yield* play.click(HtmlLocator.role("button", { name: "Acciones" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: "+ Compré más" }))
          .toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Ocultar" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: "+ Compré más" }))
          .toBeAbsent();

        // Switch to Por local segment
        yield* play.click(HtmlLocator.role("tab", { name: "Por local" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: /Once/u }))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: /Casa Perla/u }))
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            groupedCommands
          )
        )
      )
    );
  });

  it("renders Modelos as category shelves with search, Ver todos grid, and detail drill-down", async () => {
    const bracelet = {
      design: {
        id: "des-2",
        name: "Pulsera Rolo Fina",
        sku: "PUL-01",
        category: "bracelet",
        wholesalePriceMicros: toCostMicros(5000),
        retailPriceMicros: toCostMicros(8900),
        finishedStockQty: 0,
        notes: "Cadena fina regulable.",
        createdAt: "2026-12-13T00:00:00.000Z",
        updatedAt: "2026-12-13T00:00:00.000Z",
        archivedAt: null,
      },
      recipe: [
        {
          designId: "des-2",
          materialId: "mat-pearl",
          qtyPerUnitMillis: toQtyMillis(5),
          notes: "",
        },
      ],
      photos: [],
      unitCostMicros: toCostMicros(2100),
      canBuild: 12,
    };
    const necklace = {
      design: {
        id: "des-1",
        name: "Collar Perla Clásico",
        sku: "COL-PRL-01",
        category: "necklace",
        wholesalePriceMicros: toCostMicros(18_000),
        retailPriceMicros: toCostMicros(28_000),
        finishedStockQty: 0,
        notes: "Se puede usar largo o con doble vuelta.",
        createdAt: "2026-12-13T00:00:00.000Z",
        updatedAt: "2026-12-13T00:00:00.000Z",
        archivedAt: null,
      },
      recipe: [
        {
          designId: "des-1",
          materialId: "mat-pearl",
          qtyPerUnitMillis: toQtyMillis(42),
          notes: "",
        },
      ],
      photos: [],
      unitCostMicros: toCostMicros(6300),
      canBuild: 2,
    };

    const shelves = groupDesignsByCategory([bracelet, necklace], []);
    expect(shelves.map((s) => s.label)).toEqual(["Collares", "Pulseras"]);
    expect(
      filterDesigns([bracelet, necklace], "pulsera", new Map()).map(
        (d) => d.design.id
      )
    ).toEqual(["des-2"]);

    const multiDesignCommands = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once Perlas"],
          materials: [pearl],
          forecasts: [sampleForecast],
          designs: [necklace, bracelet],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.expect(Locator.text("Collares (1)")).toExist();
        yield* play.expect(Locator.text("Pulseras (1)")).toExist();

        // Open category grid via Ver todos
        yield* play.click(
          HtmlLocator.role("button", { name: "Ver todos en Pulseras" })
        );
        yield* play.expect(Locator.text("Pulseras (1)")).toExist();
        yield* play.expect(Locator.text("Collar Perla Clásico")).toBeAbsent();

        // Drill into detail from CategoryGrid, then return to Pulseras, then Modelos
        yield* play.click(
          HtmlLocator.role("button", { name: /Pulsera Rolo Fina/u })
        );
        yield* play.expect(Locator.text("Cadena fina regulable.")).toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Pulseras" }));
        yield* play.expect(Locator.text("Pulseras (1)")).toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Modelos" }));
        yield* play.expect(Locator.text("Collares (1)")).toExist();

        // Search filters shelves live
        const searchBox = HtmlLocator.role("searchbox", {
          name: "Buscar modelo",
        });
        yield* play.type(searchBox, "rolo");
        yield* play.expect(Locator.text("Pulsera Rolo Fina")).toExist();
        yield* play.expect(Locator.text("Collar Perla Clásico")).toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            multiDesignCommands
          )
        )
      )
    );
  });

  it("injects #app-config safely and keeps strict camera-safe CSP", () => {
    const html =
      '<!doctype html><html><head><title>Warehouse</title></head><body><div id="app"></div></body></html>';
    const injected = injectRuntimeIntoHtml(html, {
      siteOrigin: "https://warehouse.hanifcarroll.com",
    });
    expect(injected).toContain('id="app-config"');
    expect(injected).toContain("warehouse.hanifcarroll.com");
    expect(EFFECT_UI_CSP).toContain("script-src 'self'");
    expect(EFFECT_UI_CSP).toContain("img-src 'self' data: blob: https:");
    expect(EFFECT_UI_CSP).toContain("frame-ancestors 'none'");
  });

  it("opens sell modal, switches sale channel pricing, and adjusts finished stock on Stock view", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const story = yield* Story.make(App, { route: AppRoute.Stock() });
          story.send(
            AppMessage.CompletedLoadWorkspace({
              ok: true,
              snapshot: {
                user: null,
                serverNowIso: "2026-12-26T15:00:00.000Z",
                materials: [],
                designs: [
                  {
                    design: {
                      id: "des-stock-1",
                      name: "Collar Perla Barroca",
                      sku: "CP-01",
                      category: "necklace",
                      wholesalePriceMicros: toCostMicros(16_000),
                      retailPriceMicros: toCostMicros(24_000),
                      finishedStockQty: 4,
                      notes: "",
                      createdAt: "2026-12-26T00:00:00.000Z",
                      updatedAt: "2026-12-26T00:00:00.000Z",
                      archivedAt: null,
                    },
                    recipe: [],
                    photos: [],
                    unitCostMicros: toCostMicros(8400),
                    canBuild: 6,
                  },
                ],
                customDesignTypes: [],
                suppliers: [],
                forecasts: [],
                lowStockMaterials: [],
                recentBuilds: [],
                sales: [],

                salesHasMore: false,

                salesMonthlyRollups: [],

                salesDesignTotals: [],
              },
              error: Option.none(),
            })
          );

          story.send(AppMessage.OpenedSellModal({ designId: "des-stock-1" }));
          expect(story.model.sellForm.open).toBeTruthy();
          expect(story.model.sellForm.channel).toBe("direct");
          expect(story.model.sellForm.unitPrice).toBe("24000");

          story.send(AppMessage.SelectedSellChannel({ channel: "wholesale" }));
          expect(story.model.sellForm.channel).toBe("wholesale");
          expect(story.model.sellForm.unitPrice).toBe("16000");

          story.send(AppMessage.SteppedSellQty({ delta: 2 }));
          expect(story.model.sellForm.quantity).toBe("3");

          story.send(AppMessage.SteppedSellQty({ delta: 10 }));
          expect(story.model.sellForm.quantity).toBe("4");

          story.send(AppMessage.ClosedSellModal());
          expect(story.model.sellForm.open).toBeFalsy();

          // Fractional and over-stock quantities are rejected without submitting
          story.send(AppMessage.OpenedSellModal({ designId: "des-stock-1" }));
          story.send(
            AppMessage.UpdatedSellField({ field: "quantity", value: "1.5" })
          );
          story.send(AppMessage.SubmittedSale());
          expect(story.model.busy).toBeFalsy();
          expect(Option.isSome(story.model.statusBanner)).toBeTruthy();

          story.send(
            AppMessage.UpdatedSellField({ field: "quantity", value: "9" })
          );
          story.send(AppMessage.SubmittedSale());
          expect(story.model.busy).toBeFalsy();
          expect(
            Option.match(story.model.statusBanner, {
              onNone: () => "",
              onSome: (b) => b.message,
            })
          ).toBe("Solo tenés 4 en stock.");

          // Unsaved model edits are preserved when a sale mutation succeeds
          story.send(
            AppMessage.OpenedDesignEditor({ designId: "des-stock-1" })
          );
          story.send(
            AppMessage.UpdatedEditDesignField({
              field: "name",
              value: "Collar Editado Sin Guardar",
            })
          );
          story.send(
            AppMessage.CompletedMutation({
              ok: true,
              message: "Venta registrada",
              reload: false,
              resetScope: "sell",
            })
          );
          expect(story.model.sellForm.open).toBeFalsy();
          expect(story.model.designEditForm.name).toBe(
            "Collar Editado Sin Guardar"
          );

          story.send(AppMessage.SelectedStockTabMode({ mode: "sold" }));
          expect(story.model.stockTabMode).toBe("sold");
          story.send(
            AppMessage.SelectedSalesChannelFilter({ channel: "wholesale" })
          );
          expect(story.model.salesChannelFilter).toBe("wholesale");
          const expectedSeq = story.model.salesRequestSeq;
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: expectedSeq,
            sales: [
              {
                id: "sal-wh-1",
                designId: "des-stock-1",
                designName: "Collar Perla Barroca",
                quantitySold: 1,
                channel: "wholesale",
                unitPriceMicros: toCostMicros(16_000),
                totalRevenueMicros: toCostMicros(16_000),
                unitCostMicros: toCostMicros(8400),
                totalCostMicros: toCostMicros(8400),
                status: "active",
                notes: "",
                soldAt: "2026-12-26T14:00:00.000Z",
                voidedAt: null,
              },
            ],
            hasMore: true,
            append: false,
          });
          expect(story.model.salesLoading).toBeFalsy();
          expect(story.model.workspace.sales.map((s) => s.id)).toEqual([
            "sal-wh-1",
          ]);

          // Stale out-of-order response with older requestSeq is ignored
          story.send(
            AppMessage.CompletedLoadSales({
              ok: true,
              requestSeq: expectedSeq - 1,
              sales: [],
              hasMore: false,
              append: false,
              error: Option.none(),
            })
          );
          expect(story.model.workspace.sales.map((s) => s.id)).toEqual([
            "sal-wh-1",
          ]);
          expect(story.model.workspace.salesHasMore).toBeTruthy();

          // Load more appends next page
          story.send(AppMessage.RequestedLoadMoreSales());
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: story.model.salesRequestSeq,
            sales: [
              {
                id: "sal-wh-2",
                designId: "des-stock-1",
                designName: "Collar Perla Barroca",
                quantitySold: 2,
                channel: "wholesale",
                unitPriceMicros: toCostMicros(16_000),
                totalRevenueMicros: toCostMicros(32_000),
                unitCostMicros: toCostMicros(8400),
                totalCostMicros: toCostMicros(16_800),
                status: "active",
                notes: "",
                soldAt: "2026-12-25T14:00:00.000Z",
                voidedAt: null,
              },
            ],
            hasMore: false,
            append: true,
          });
          expect(story.model.workspace.sales.map((s) => s.id)).toEqual([
            "sal-wh-1",
            "sal-wh-2",
          ]);
          expect(story.model.workspace.salesHasMore).toBeFalsy();

          // Stale selected month filter is cleared when reload rollups no longer contain it
          story.send(
            AppMessage.SelectedSalesMonthFilter({ monthKey: "2026-10" })
          );
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: story.model.salesRequestSeq,
            sales: [],
            hasMore: false,
            append: false,
          });
          story.send(
            AppMessage.CompletedLoadWorkspace({
              ok: true,
              snapshot: {
                ...story.model.workspace,
                salesMonthlyRollups: [],
              },
              error: Option.none(),
            })
          );
          expect(story.model.salesMonthFilter).toBe("");
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: story.model.salesRequestSeq,
            sales: [],
            hasMore: false,
            append: false,
          });

          story.send(
            AppMessage.OpenedFinishedStockAdjustModal({
              designId: "des-stock-1",
            })
          );
          expect(story.model.finishedStockAdjustForm.open).toBeTruthy();
          story.send(
            AppMessage.UpdatedFinishedStockAdjustField({
              field: "direction",
              value: "remove",
            })
          );
          expect(story.model.finishedStockAdjustForm.direction).toBe("remove");
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              Router.memory({ routes: AppRoute, url: "/stock" }),
              ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer()))
            )
          )
        )
      )
    );
  });

  it("hides mobile header on downward scroll, reveals on upward scroll, and ignores overscroll bounce", () => {
    const page = { viewportHeight: 800, documentHeight: 2400, isMobile: true };
    let state = createInitialMobileHeaderScrollState({ ...page, scrollY: 0 });
    expect(state.hidden).toBeFalsy();
    expect(state.scrolled).toBeFalsy();

    // Negative iOS rubber-band overscroll at top keeps header visible
    state = stepMobileHeaderScroll(state, { ...page, scrollY: -24 });
    expect(state.hidden).toBeFalsy();
    expect(state.scrolled).toBeFalsy();

    // Within top zone stays visible even when scrolling down
    state = stepMobileHeaderScroll(state, { ...page, scrollY: 48 });
    expect(state.hidden).toBeFalsy();
    expect(state.scrolled).toBeTruthy();

    // Small downward jitter past top zone below threshold stays visible
    state = stepMobileHeaderScroll(state, { ...page, scrollY: 60 });
    expect(state.hidden).toBeFalsy();

    // Intentional downward scroll hides header
    state = stepMobileHeaderScroll(state, { ...page, scrollY: 84 });
    expect(state.hidden).toBeTruthy();
    expect(state.scrolled).toBeTruthy();

    // Tiny upward jitter below reveal threshold keeps header hidden
    state = stepMobileHeaderScroll(state, { ...page, scrollY: 78 });
    expect(state.hidden).toBeTruthy();

    // Intentional upward scroll reveals header
    state = stepMobileHeaderScroll(state, { ...page, scrollY: 66 });
    expect(state.hidden).toBeFalsy();

    // Starting visible at the bottom: rubber-band past maxScroll (1620 -> 1600) must NOT hide
    let bottomVisible = createInitialMobileHeaderScrollState(
      { ...page, scrollY: 1600 },
      false
    );
    bottomVisible = stepMobileHeaderScroll(bottomVisible, {
      ...page,
      scrollY: 1620,
    });
    expect(bottomVisible.hidden).toBeFalsy();
    bottomVisible = stepMobileHeaderScroll(bottomVisible, {
      ...page,
      scrollY: 1600,
    });
    expect(bottomVisible.hidden).toBeFalsy();

    // Hidden at the bottom: rubber-band past maxScroll (1620 -> 1600) stays hidden,
    // while genuine upward scroll (1600 -> 1580) reveals the header
    state = stepMobileHeaderScroll(state, { ...page, scrollY: 1600 });
    expect(state.hidden).toBeTruthy();
    state = stepMobileHeaderScroll(state, { ...page, scrollY: 1620 });
    expect(state.hidden).toBeTruthy();
    state = stepMobileHeaderScroll(state, { ...page, scrollY: 1600 });
    expect(state.hidden).toBeTruthy();
    state = stepMobileHeaderScroll(state, { ...page, scrollY: 1580 });
    expect(state.hidden).toBeFalsy();

    // Desktop viewport tracks scrolled shadow without hiding, and resizing to mobile stays visible
    let desktop = createInitialMobileHeaderScrollState({
      ...page,
      scrollY: 0,
      isMobile: false,
    });
    desktop = stepMobileHeaderScroll(desktop, {
      ...page,
      scrollY: 500,
      isMobile: false,
    });
    expect(desktop.hidden).toBeFalsy();
    expect(desktop.scrolled).toBeTruthy();
    const resizedToMobile = stepMobileHeaderScroll(desktop, {
      ...page,
      scrollY: 500,
      isMobile: true,
    });
    expect(resizedToMobile.hidden).toBeFalsy();

    // Short non-scrollable page never hides header
    const shortPage = {
      viewportHeight: 800,
      documentHeight: 840,
      isMobile: true,
    };
    let shortState = createInitialMobileHeaderScrollState({
      ...shortPage,
      scrollY: 0,
    });
    shortState = stepMobileHeaderScroll(shortState, {
      ...shortPage,
      scrollY: 40,
    });
    expect(shortState.hidden).toBeFalsy();
  });

  it("emits coalesced scroll/resize transitions and cleans up listeners in createMobileHeaderScrollStream", async () => {
    const origScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    const origInnerHeight = Object.getOwnPropertyDescriptor(
      window,
      "innerHeight"
    );
    const origMatchMedia = window.matchMedia;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    const origScrollHeight = Object.getOwnPropertyDescriptor(
      document.documentElement,
      "scrollHeight"
    );

    let mockScrollY = 0;
    const mockInnerHeight = 800;
    const mockScrollHeight = 2400;
    let mockIsDesktop = false;
    const rafHandlers = new Map<number, FrameRequestCallback>();
    const cancelledRafIds: Array<number> = [];
    let nextRafId = 1;

    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => mockScrollY,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      get: () => mockInnerHeight,
    });
    Object.defineProperty(document.documentElement, "scrollHeight", {
      configurable: true,
      get: () => mockScrollHeight,
    });
    window.matchMedia = ((query: string) =>
      ({
        matches: mockIsDesktop,
        media: query,
      }) as MediaQueryList) as typeof window.matchMedia;
    window.requestAnimationFrame = (frameHandler: FrameRequestCallback) => {
      const id = nextRafId;
      nextRafId += 1;
      rafHandlers.set(id, frameHandler);
      return id;
    };
    window.cancelAnimationFrame = (id: number) => {
      cancelledRafIds.push(id);
      rafHandlers.delete(id);
    };

    const flushRaf = () => {
      const entries = [...rafHandlers.entries()];
      rafHandlers.clear();
      for (const [, frameHandler] of entries) {
        frameHandler(16);
      }
    };

    const changes: Array<MobileHeaderScrollChange> = [];
    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const fiber = yield* createMobileHeaderScrollStream({
            initialHidden: false,
          }).pipe(
            Stream.runForEach((change) =>
              Effect.sync(() => {
                changes.push(change);
              })
            ),
            Effect.forkChild
          );

          yield* Effect.yieldNow;
          expect(changes).toEqual([{ hidden: false, scrolled: false }]);

          // Multiple scroll events within one frame coalesce into a single rAF flush
          mockScrollY = 40;
          window.dispatchEvent(new window.Event("scroll"));
          mockScrollY = 120;
          window.dispatchEvent(new window.Event("scroll"));
          expect(rafHandlers.size).toBe(1);

          flushRaf();
          yield* Effect.yieldNow;
          expect(changes).toEqual([
            { hidden: false, scrolled: false },
            { hidden: true, scrolled: true },
          ]);

          // Resize to desktop viewport immediately reveals the header
          mockIsDesktop = true;
          window.dispatchEvent(new window.Event("resize"));
          flushRaf();
          yield* Effect.yieldNow;
          expect(changes).toEqual([
            { hidden: false, scrolled: false },
            { hidden: true, scrolled: true },
            { hidden: false, scrolled: true },
          ]);

          // Queue a frame, then interrupt stream -> finalizer must cancel pending rAF and remove listeners
          mockIsDesktop = false;
          mockScrollY = 200;
          window.dispatchEvent(new window.Event("scroll"));
          expect(rafHandlers.size).toBe(1);

          yield* Fiber.interrupt(fiber);
          expect(cancelledRafIds).toHaveLength(1);

          // Subsequent scroll events must not queue new frames
          mockScrollY = 300;
          window.dispatchEvent(new window.Event("scroll"));
          expect(rafHandlers.size).toBe(0);
        })
      );
    } finally {
      if (origScrollY) {
        Object.defineProperty(window, "scrollY", origScrollY);
      }
      if (origInnerHeight) {
        Object.defineProperty(window, "innerHeight", origInnerHeight);
      }
      if (origScrollHeight) {
        Object.defineProperty(
          document.documentElement,
          "scrollHeight",
          origScrollHeight
        );
      }
      window.matchMedia = origMatchMedia;
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });

  it("wires mobile header scroll state in App, ignores scroll during modals, and resyncs on same-route tab tap", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const story = yield* Story.make(App, { route: AppRoute.Home() });
          expect(story.model.mobileHeaderHidden).toBeFalsy();
          expect(story.model.mobileHeaderScrolled).toBeFalsy();
          expect(story.model.mobileHeaderScrollEpoch).toBe(0);

          story.send(
            AppMessage.UpdatedMobileHeaderScroll({
              hidden: true,
              scrolled: true,
            })
          );
          expect(story.model.mobileHeaderHidden).toBeTruthy();
          expect(story.model.mobileHeaderScrolled).toBeTruthy();

          // Tapping the active tab (same route) restores header and increments epoch so stream restarts in sync
          story.send(AppMessage.ChangedRoute({ route: AppRoute.Home() }));
          expect(story.model.mobileHeaderHidden).toBeFalsy();
          expect(story.model.mobileHeaderScrolled).toBeFalsy();
          expect(story.model.mobileHeaderScrollEpoch).toBe(1);
          story.resolve(LoadWorkspaceCommand, {
            ok: true,
            snapshot: EMPTY_WORKSPACE,
          });

          // Cross-route change also restores header and increments epoch
          story.send(
            AppMessage.UpdatedMobileHeaderScroll({
              hidden: true,
              scrolled: true,
            })
          );
          story.send(AppMessage.ChangedRoute({ route: AppRoute.Stock() }));
          expect(story.model.mobileHeaderHidden).toBeFalsy();
          expect(story.model.mobileHeaderScrolled).toBeFalsy();
          expect(story.model.mobileHeaderScrollEpoch).toBe(2);
          story.resolve(LoadWorkspaceCommand, {
            ok: true,
            snapshot: EMPTY_WORKSPACE,
          });

          // Scroll events are ignored while the finished-stock adjust modal is open
          story.send(
            AppMessage.OpenedFinishedStockAdjustModal({ designId: null })
          );
          story.send(
            AppMessage.UpdatedMobileHeaderScroll({
              hidden: true,
              scrolled: true,
            })
          );
          expect(story.model.mobileHeaderHidden).toBeFalsy();
          story.send(AppMessage.ClosedFinishedStockAdjustModal());

          // Scroll events are also ignored while the sell modal is open
          story.send(
            AppMessage.CompletedLoadWorkspace({
              ok: true,
              error: Option.none(),
              snapshot: {
                ...EMPTY_WORKSPACE,
                designs: [
                  {
                    design: {
                      id: "des-1",
                      name: "Collar Perla",
                      sku: "COL-PRL-01",
                      category: "necklace",
                      notes: "",
                      retailPriceMicros: toCostMicros(10_000),
                      wholesalePriceMicros: toCostMicros(6000),
                      finishedStockQty: 3,
                      createdAt: "2026-12-01T00:00:00.000Z",
                      updatedAt: "2026-12-01T00:00:00.000Z",
                      archivedAt: null,
                    },
                    recipe: [],
                    photos: [],
                    unitCostMicros: toCostMicros(2000),
                    canBuild: 0,
                  },
                ],
              },
            })
          );
          story.send(AppMessage.OpenedSellModal({ designId: "des-1" }));
          expect(story.model.sellForm.open).toBeTruthy();
          story.send(
            AppMessage.UpdatedMobileHeaderScroll({
              hidden: true,
              scrolled: true,
            })
          );
          expect(story.model.mobileHeaderHidden).toBeFalsy();
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              Router.memory({ routes: AppRoute, url: "/" }),
              ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer()))
            )
          )
        )
      )
    );
  });

  it("resyncs hydrated mobile header scroll after tapping the active navigation tab", async () => {
    const origScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    const origInnerHeight = Object.getOwnPropertyDescriptor(
      window,
      "innerHeight"
    );
    const origMatchMedia = window.matchMedia;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    const origScrollHeight = Object.getOwnPropertyDescriptor(
      document.documentElement,
      "scrollHeight"
    );

    let mockScrollY = 0;
    const rafHandlers = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;

    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => mockScrollY,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      get: () => 800,
    });
    Object.defineProperty(document.documentElement, "scrollHeight", {
      configurable: true,
      get: () => 2400,
    });
    window.matchMedia = ((query: string) =>
      ({
        matches: false,
        media: query,
      }) as MediaQueryList) as typeof window.matchMedia;
    window.requestAnimationFrame = (frameHandler: FrameRequestCallback) => {
      const id = nextRafId;
      nextRafId += 1;
      rafHandlers.set(id, frameHandler);
      return id;
    };
    window.cancelAnimationFrame = (id: number) => {
      rafHandlers.delete(id);
    };

    const flushRaf = () => {
      const entries = [...rafHandlers.entries()];
      rafHandlers.clear();
      for (const [, frameHandler] of entries) {
        frameHandler(16);
      }
    };

    try {
      window.history.replaceState(null, "", "/materials");
      document.body.innerHTML = '<div id="app"></div>';
      const container = document.querySelector("#app");
      if (!container) throw new Error("Expected #app container");

      const commands = makeTestCommands();
      const rendered = await Effect.runPromise(
        ssr(App, Router.props(AppRoute), { budget: "300 millis" }).pipe(
          Effect.scoped,
          Effect.provide(
            Layer.mergeAll(
              Router.memory({ routes: AppRoute, url: "/materials" }),
              TestHost.layer(),
              TestClock.layer(),
              commands
            )
          )
        )
      );
      container.innerHTML = rendered.html;

      const hydrateLayer = HtmlHydrate.hydrate(
        App,
        Router.props(AppRoute),
        container,
        rendered.state
      ).pipe(
        Layer.provide(
          Layer.mergeAll(
            BrowserRouter.layer({ routes: AppRoute, window }),
            commands
          )
        )
      );

      await Effect.runPromise(
        Effect.gen(function* () {
          yield* Effect.yieldNow;
          const header =
            container.querySelector<HTMLElement>("header.ds-header");
          expect(header).not.toBeNull();
          expect(header?.dataset.mobileHidden).toBe("false");

          // Scroll down -> hides mobile header
          mockScrollY = 300;
          window.dispatchEvent(new window.Event("scroll"));
          flushRaf();
          yield* Effect.yieldNow;
          expect(header?.dataset.mobileHidden).toBe("true");
          expect(header?.dataset.scrolled).toBe("true");

          // Tap the active "Insumos" tab -> restores header and restarts stream in sync
          const activeTab = container.querySelector('nav a[href="/materials"]');
          expect(activeTab).not.toBeNull();
          activeTab?.dispatchEvent(
            new window.MouseEvent("click", { bubbles: true, cancelable: true })
          );
          yield* Effect.yieldNow;
          yield* Effect.yieldNow;
          expect(header?.dataset.mobileHidden).toBe("false");
          expect(header?.dataset.scrolled).toBe("true");

          // Scrolling further down must hide the header again
          mockScrollY = 600;
          window.dispatchEvent(new window.Event("scroll"));
          flushRaf();
          yield* Effect.yieldNow;
          expect(header?.dataset.mobileHidden).toBe("true");
          expect(header?.dataset.scrolled).toBe("true");
        }).pipe(Effect.scoped, Effect.provide(hydrateLayer))
      );
    } finally {
      window.history.replaceState(null, "", "/");
      if (origScrollY) {
        Object.defineProperty(window, "scrollY", origScrollY);
      }
      if (origInnerHeight) {
        Object.defineProperty(window, "innerHeight", origInnerHeight);
      }
      if (origScrollHeight) {
        Object.defineProperty(
          document.documentElement,
          "scrollHeight",
          origScrollHeight
        );
      }
      window.matchMedia = origMatchMedia;
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });
});
