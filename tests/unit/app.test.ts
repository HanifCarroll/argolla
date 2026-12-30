// @vitest-environment happy-dom
import { setTimeout as delay } from "node:timers/promises";

import { Router } from "@effect/ui";
import { BrowserRouter, Html, HtmlHydrate } from "@effect/ui/html";
import { HtmlLocator, HtmlPlay, ssr } from "@effect/ui/html/testing";
import { Locator, Story, TestHost } from "@effect/ui/testing";
import { Deferred, Effect, Exit, Layer, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "vitest";

import { App, AppMessage } from "../../src/App.ts";
import { COPY_ERRORS } from "../../src/copy/esAr.ts";
import { toCostMicros, toQtyMillis } from "../../src/domain/types.ts";
import { AppRoute } from "../../src/routes.ts";
import { injectRuntimeIntoHtml } from "../../src/server/html-runtime.ts";
import { EFFECT_UI_CSP } from "../../src/server/security.ts";
import {
  ClaspClient,
  ClaspCommandsLayer,
  EMPTY_WORKSPACE,
  LoadExpensesCommand,
  LoadSalesCommand,
  AdjustFinishedStockCommand,
  CreateDesignCommand,
  CreateExpenseCommand,
  CreateMaterialCommand,
  DeleteDesignPhotoCommand,
  DeliverCommissionCommand,
  PreparePhotoFileCommand,
  RecordSaleCommand,
  RefreshWorkspaceCommand,
  UpdateMaterialCommand,
  VoidSaleCommand,
  WorkspaceQuery,
  type WorkspaceSnapshot,
} from "../../src/services/ClaspClient.ts";
import {
  filterDesigns,
  filterMaterials,
  groupDesignsByCategory,
  groupMaterials,
} from "../../src/ui/catalog.ts";
import type { ViewModel } from "../../src/ui/model.ts";
import {
  computeMaterialUnitCostMicros,
  filterRecipeMaterials,
  normalizePhotoDataUrl,
} from "../../src/ui/model.ts";
import { renderStockView } from "../../src/ui/StockView.ts";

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
  localStockQty: 0,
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
              localStockQty: 0,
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

const makeTestSaleRecord = (
  id: string,
  channel: "direct" | "wholesale",
  soldAt: string
): WorkspaceSnapshot["sales"][number] => ({
  id,
  designId: "des-pg-1",
  designName: "Pulsera Alba",
  quantitySold: 1,
  channel,
  stockSource: "studio",
  commissionId: null,
  clientName: "",
  isCustom: false,
  unitPriceMicros: toCostMicros(12_000),
  totalRevenueMicros: toCostMicros(12_000),
  unitCostMicros: toCostMicros(4000),
  totalCostMicros: toCostMicros(4000),
  status: "active",
  notes: "",
  soldAt,
  voidedAt: null,
});

const decodeBase64Bytes = (b64: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(b64);
  const buffer = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.codePointAt(i) ?? 0;
  }
  return bytes;
};

const makeDelayedFile = (
  name: string,
  mimeType: string,
  bytes: Uint8Array<ArrayBuffer>
) => {
  const gate = Deferred.makeUnsafe<true, Error>();
  const file = new File([bytes], name, { type: mimeType });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => {
      await Effect.runPromise(Deferred.await(gate));
      return bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength
      );
    },
  });
  return {
    file,
    resolve: () => {
      Deferred.doneUnsafe(gate, Exit.succeed(true));
    },
    reject: (reason: Error) => {
      Deferred.doneUnsafe(gate, Exit.fail(reason));
    },
  };
};

describe("Warehouse UI and PWA runtime", () => {
  it("tracks theme, stepper, total-cost mode with Argentine comma, adjust direction, and routes in Story", async () => {
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Home() }).loaded(
          "workspace",
          EMPTY_WORKSPACE
        );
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

  it("opens a supply from a model and returns through its dependent designs", async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Collar Perla Clásico/u })
        );
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla de río 6 mm/u })
        );
        yield* play.expect(Locator.text("Se usa en")).toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: /Collar Perla Clásico/u })
        );
        yield* play.expect(Locator.text("Editar modelo")).toExist();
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

  it.each([AppRoute.Designs(), AppRoute.Home(), AppRoute.Stock()])(
    "returns to the catalog after leaving a linked supply via %s",
    async (route) => {
      await Effect.runPromise(
        Effect.sync(() => {
          const story = Story.start(App, { route: AppRoute.Designs() }).loaded(
            "workspace",
            EMPTY_WORKSPACE
          );
          story.send(
            AppMessage.OpenedSupplies({
              view: "material",
              materialId: pearl.id,
            })
          );
          story.resolve(Router.Push, "navigated");
          expect(story.model.linkedMaterial).toBeTruthy();
          story.send(AppMessage.ChangedRoute({ route }));
          story.send(AppMessage.ChangedRoute({ route: AppRoute.Materials() }));
          expect(story.model.linkedMaterial).toBeFalsy();
          expect(
            Option.isNone(story.model.expandedMaterialActionsId)
          ).toBeTruthy();
        }).pipe(
          Effect.provide(Router.memory({ routes: AppRoute, url: "/designs" }))
        )
      );
    }
  );

  it("limits history to three rows and loads earlier entries on demand", async () => {
    const recentBuilds = Array.from({ length: 25 }, (_, index) => ({
      id: String(index),
      designId: "design",
      designName: `Modelo ${index}`,
      quantityBuilt: 1,
      finishedStockAdded: 1,
      totalCostMicros: 0,
      status: "active" as const,
      notes: "",
      builtAt: "2026-12-28T01:00:00Z",
      voidedAt: null,
      snapshots: [],
    }));
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.expect(Locator.text("1 × Modelo 2")).toExist();
        yield* play.expect(Locator.text("1 × Modelo 3")).toBeAbsent();
        yield* play.click(HtmlLocator.role("button", { name: "Ver todo" }));
        yield* play.expect(Locator.text("1 × Modelo 24")).toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Ver anteriores" })
        );
        yield* play.expect(Locator.text("Ver anteriores")).toBeAbsent();
        yield* play.click(HtmlLocator.role("button", { name: "Ver menos" }));
        yield* play.expect(Locator.text("1 × Modelo 24")).toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/" }),
            TestHost.layer(),
            TestClock.layer(),
            ClaspCommandsLayer.pipe(
              Layer.provide(ClaspClient.testLayer({ recentBuilds }))
            )
          )
        )
      )
    );
  });

  it("drops stale build pages on workspace refresh and ignores delayed pages", async () => {
    await Effect.runPromise(
      Effect.sync(() => {
        const build = {
          id: "current",
          designId: "1",
          designName: "Collar",
          quantityBuilt: 1,
          finishedStockAdded: 1,
          totalCostMicros: 0,
          status: "active" as const,
          notes: "",
          builtAt: "2026-12-28T01:00:00Z",
          voidedAt: null,
          snapshots: [],
        };
        const story = Story.start(App, { route: AppRoute.Home() }).loaded(
          "workspace",
          { ...EMPTY_WORKSPACE, recentBuilds: [build] }
        );
        story.send(
          AppMessage.ReceivedOlderBuilds({
            cursorId: "current",
            rows: [{ ...build, id: "older" }],
          })
        );
        expect(story.model.olderBuilds).toHaveLength(1);
        story.send(
          AppMessage.SyncedWorkspaceQuery({ availableSaleMonths: [] })
        );
        expect(story.model.historyEnd).toBeFalsy();
        story.send(
          AppMessage.ReceivedOlderBuilds({
            cursorId: "older",
            rows: [{ ...build, id: "stale" }],
          })
        );
        expect(story.model.olderBuilds).toHaveLength(0);
      }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: "/" })))
    );
  });

  it.each([true, false])(
    "shows available designs first with fallback to shortages (ready=%s)",
    async (ready) => {
      const missing = {
        ...sampleForecast,
        designId: "missing",
        designName: "Cadena agotada",
        canBuild: 0,
      };

      await Effect.runPromise(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          if (ready) {
            yield* play.expect(Locator.text("Cadena agotada")).toBeAbsent();
            yield* play.click(
              HtmlLocator.role("button", { name: "Faltantes (1)" })
            );
          }
          yield* play.expect(Locator.text("Cadena agotada")).toExist();
          yield* play.expect(Locator.text("Hice 1")).toBeAbsent();
        }).pipe(
          Effect.scoped,
          Effect.provide(
            Layer.mergeAll(
              Router.memory({ routes: AppRoute, url: "/" }),
              TestHost.layer(),
              TestClock.layer(),
              ClaspCommandsLayer.pipe(
                Layer.provide(
                  ClaspClient.testLayer({
                    materials: [pearl],
                    forecasts: ready ? [missing, sampleForecast] : [missing],
                  })
                )
              )
            )
          )
        )
      );
    }
  );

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
        serverText: "Cerrar sesión",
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
      expect(item.rendered.html).toContain("hidden border-b border-border");
      expect(item.rendered.html).toContain("sm:block");
      expect(item.rendered.html).toContain("env(safe-area-inset-top)");
      expect(item.rendered.html).not.toContain("Empezá en 3 pasos simples");
      expect(item.rendered.adopted.length).toBeGreaterThan(0);
    }
    expect(ssrChecks[0]?.rendered.html).toContain("Collar Perla Clásico");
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
        expect(container.textContent).not.toContain(
          "No encontramos esta pantalla"
        );
      }).pipe(Effect.scoped, Effect.provide(hydrateLayer))
    );

    container.remove();
    window.history.replaceState(null, "", "/");
  });

  it("supports multiple photos and persistent custom types on Nuevo modelo", async () => {
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Designs() }).loaded(
          "workspace",
          EMPTY_WORKSPACE
        );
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

        expect(story.model.optimisticDesignTypes).toEqual(["Choker"]);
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
        const story = Story.start(App, { route: AppRoute.Designs() }).loaded(
          "workspace",
          EMPTY_WORKSPACE
        );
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
        const story = Story.start(App, { route: AppRoute.Materials() }).loaded(
          "workspace",
          EMPTY_WORKSPACE
        );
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
          AppMessage.PickedNewMaterialPhoto({
            file: new File([new Uint8Array([1])], "perlas.png", {
              type: "image/png",
            }),
          })
        );
        const photoReqId = story.model.materialForm.activePhotoRequestId ?? 0;
        expect(photoReqId).toBeGreaterThan(0);
        story.resolve(PreparePhotoFileCommand, {
          ok: true as const,
          fileName: "perlas.png",
          mimeType: "image/png",
          dataUrl: "data:image/png;base64,dGVzdA==",
        });
        expect(story.model.materialForm.activePhotoRequestId).toBeNull();
        expect(story.model.materialForm.unit).toBe("strand");
        expect(story.model.materialForm.notes).toBe(
          "Perlas de agua dulce por tira."
        );
        expect(story.model.materialForm.photo?.mimeType).toBe("image/png");
        expect(story.model.materialForm.photo?.dataUrl).toBe(
          "data:image/png;base64,dGVzdA=="
        );
      }).pipe(
        Effect.provide(Router.memory({ routes: AppRoute, url: "/materials" }))
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play
          .expect(Locator.text("Tira de aprox. 45 perlas blanco mate."))
          .toBeAbsent();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Editar" }))
          .toBeAbsent();
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla de río 6 mm/u })
        );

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
        const story = Story.start(App, { route: AppRoute.Designs() }).loaded(
          "workspace",
          {
            ...EMPTY_WORKSPACE,
            serverNowIso: "2026-12-26T15:00:00.000Z",
            materials: [pearl],
            suppliers: ["Once Perlas"],
          }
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
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla de río 6 mm/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));
        yield* play
          .expect(
            Locator.text(
              "«Perla de río 6 mm» se usa en «Collar Perla Clásico». Primero agregá el insumo nuevo en Insumos para poder reemplazarlo y eliminarlo."
            )
          )
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sí, eliminar" }))
          .toBeAbsent();
        yield* play.click(HtmlLocator.role("button", { name: "Entendido" }));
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
                localStockQty: 0,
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
        localStockQty: 0,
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
        const story = Story.start(App, { route: AppRoute.Designs() }).loaded(
          "workspace",
          {
            ...EMPTY_WORKSPACE,
            serverNowIso: "2026-12-26T15:00:00.000Z",
            materials: [pearl, strandMaterial],
            designs: [designWithPhoto],
            suppliers: ["Once Perlas"],
            forecasts: [sampleForecast],
          }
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
        const story = Story.start(App, { route: AppRoute.Designs() }).loaded(
          "workspace",
          EMPTY_WORKSPACE
        );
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

    const lowOnly = filterMaterials([chain, lowPearl, clasp], "", true);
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
        yield* play.expect(Locator.text("Cadena Rolo Dorada")).toExist();
        yield* play.expect(Locator.text("Baño dorado brillante.")).toBeAbsent();
        yield* play.expect(Locator.text("Broche Langosta 12mm")).toBeAbsent();

        // Action buttons stay hidden until the supply is opened
        yield* play
          .expect(HtmlLocator.role("button", { name: "+ Compré más" }))
          .toBeAbsent();
        yield* play.click(
          HtmlLocator.role("button", { name: /Broches y argollas/u })
        );
        yield* play.expect(Locator.text("Broche Langosta 12mm")).toExist();
        yield* play.expect(Locator.text("Acero quirúrgico.")).toBeAbsent();

        // Switch to Stock bajo segment
        yield* play.click(
          HtmlLocator.role("button", { name: "Stock bajo (1)" })
        );
        yield* play.expect(Locator.text("Perla Barroca 8mm")).toExist();
        yield* play.expect(Locator.text("Cadena Rolo Dorada")).toBeAbsent();

        // Reveal actions on the low-stock item, then hide again
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla Barroca 8mm/u })
        );
        yield* play
          .expect(HtmlLocator.role("button", { name: "+ Compré más" }))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla Barroca 8mm/u })
        );
        yield* play
          .expect(HtmlLocator.role("button", { name: "+ Compré más" }))
          .toBeAbsent();

        // Supplier groups keep the stock filter
        yield* play.click(HtmlLocator.role("tab", { name: "Por local" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: /Once/u }))
          .toBeAbsent();
        yield* play.click(HtmlLocator.role("button", { name: "Todos" }));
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
        localStockQty: 0,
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
        localStockQty: 0,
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
          const stockSnapshot = {
            ...EMPTY_WORKSPACE,
            serverNowIso: "2026-12-26T15:00:00.000Z",
            salesMonthlyRollups: [
              {
                monthKey: "2026-10",
                channel: "wholesale" as const,
                saleCount: 1,
                unitsSold: 1,
                revenueMicros: toCostMicros(16_000),
                costMicros: toCostMicros(8400),
              },
            ],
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
                  localStockQty: 0,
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
          };
          const story = (yield* Story.make(App, {
            route: AppRoute.Stock(),
          })).loaded("workspace", stockSnapshot);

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
          ).toBe("Solo tenés 4 en taller.");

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
                stockSource: "studio",
                commissionId: null,
                clientName: "",
                isCustom: false,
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
          expect(story.model.salesPageOverride?.sales.map((s) => s.id)).toEqual(
            ["sal-wh-1"]
          );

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
          expect(story.model.salesPageOverride?.sales.map((s) => s.id)).toEqual(
            ["sal-wh-1"]
          );
          expect(story.model.salesPageOverride?.hasMore).toBeTruthy();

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
                stockSource: "studio",
                commissionId: null,
                clientName: "",
                isCustom: false,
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
          expect(story.model.salesPageOverride?.sales.map((s) => s.id)).toEqual(
            ["sal-wh-1", "sal-wh-2"]
          );
          expect(story.model.salesPageOverride?.hasMore).toBeFalsy();

          // Stale selected month filter is cleared when workspace query refreshes without it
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
          story.resolve(LoadExpensesCommand, {
            ok: true,
            requestSeq: story.model.expensesRequestSeq,
            expenses: [],
            hasMore: false,
            append: false,
          });
          story.loaded("workspace", {
            ...stockSnapshot,
            salesMonthlyRollups: [],
          });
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

  it("renders a loading skeleton instead of onboarding or empty states when SSR misses budget, and shows onboarding only for genuinely empty workspaces", async () => {
    const emptyCommands = ClaspCommandsLayer.pipe(
      Layer.provide(ClaspClient.testLayer())
    );
    const slowCommands = Layer.merge(
      emptyCommands,
      WorkspaceQuery.toLayer(() => Effect.never)
    );

    // Budget miss on every workspace route shows calm loading skeleton, never onboarding or empty copy
    const budgetMissedRenders = await Promise.all(
      ["/", "/materials", "/designs", "/stock"].map(
        async (url) =>
          await Effect.runPromise(
            ssr(App, Router.props(AppRoute), { budget: "0 millis" }).pipe(
              Effect.scoped,
              Effect.provide(
                Layer.mergeAll(
                  Router.memory({ routes: AppRoute, url }),
                  TestHost.layer(),
                  TestClock.layer(),
                  slowCommands
                )
              )
            )
          )
      )
    );
    for (const rendered of budgetMissedRenders) {
      expect(rendered.html).toContain('role="status"');
      expect(rendered.html).toContain("Cargando tu taller...");
      expect(rendered.html).not.toContain("Empezá en 3 pasos simples");
      expect(rendered.html).not.toContain("Todavía no cargaste insumos");
      expect(rendered.html).not.toContain("Todavía no hay modelos");
      expect(rendered.html).not.toContain("Todavía no cargaste ningún modelo");
    }

    // Genuinely empty workspace still renders the 3-step onboarding card once loaded
    const emptyRendered = await Effect.runPromise(
      ssr(App, Router.props(AppRoute), { budget: "300 millis" }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/" }),
            TestHost.layer(),
            TestClock.layer(),
            emptyCommands
          )
        )
      )
    );
    expect(emptyRendered.html).toContain("Empezá en 3 pasos simples");
    expect(emptyRendered.html).not.toContain("Cargando tu taller...");

    // Failed initial workspace load renders error state with Reintentar button
    const failingCommands = Layer.merge(
      emptyCommands,
      WorkspaceQuery.toLayer(() =>
        Effect.fail("D1 temporalmente no disponible")
      )
    );
    const errorRendered = await Effect.runPromise(
      ssr(App, Router.props(AppRoute), { budget: "300 millis" }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/" }),
            TestHost.layer(),
            TestClock.layer(),
            failingCommands
          )
        )
      )
    );
    expect(errorRendered.html).toContain(
      "No pudimos cargar los datos de tu taller"
    );
    expect(errorRendered.html).toContain("D1 temporalmente no disponible");
    expect(errorRendered.html).toContain("Reintentar");
    expect(errorRendered.html).not.toContain("Empezá en 3 pasos simples");

    // Clicking Reintentar issues RefreshWorkspaceCommand (invalidating WorkspaceQuery)
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const story = (yield* Story.make(App, {
            route: AppRoute.Home(),
          })).loadFailed("workspace", "Error de red");
          story.send(AppMessage.RequestedLoadWorkspace());
          story.resolve(RefreshWorkspaceCommand, undefined);
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              Router.memory({ routes: AppRoute, url: "/" }),
              emptyCommands
            )
          )
        )
      )
    );
  });

  it("never queries workspace on /login or 404, clears overlays on settle, and handles stale refresh failure and filtered sales recovery", async () => {
    // 1. /login and 404 routes must perform zero WorkspaceQuery fetches
    let unexpectedLoads = 0;
    const countingCommands = Layer.merge(
      ClaspCommandsLayer.pipe(
        Layer.provide(ClaspClient.testLayer({ user: null }))
      ),
      WorkspaceQuery.toLayer(() =>
        Effect.sync(() => {
          unexpectedLoads += 1;
          return EMPTY_WORKSPACE;
        })
      )
    );
    const noLoadRenders = await Promise.all(
      ["/login", "/ruta-inexistente"].map(
        async (url) =>
          await Effect.runPromise(
            ssr(App, Router.props(AppRoute), { budget: "300 millis" }).pipe(
              Effect.scoped,
              Effect.provide(
                Layer.mergeAll(
                  Router.memory({ routes: AppRoute, url }),
                  TestHost.layer(),
                  TestClock.layer(),
                  countingCommands
                )
              )
            )
          )
      )
    );
    expect(unexpectedLoads).toBe(0);
    expect(noLoadRenders[0]?.html).toContain("Continuar con Google");
    expect(noLoadRenders[1]?.html).toContain("No encontramos esta pantalla");

    // 2. Real mutation invalidation -> failed workspace refetch shows error banner, disables mutations, and recovers on Reintentar
    const designStock: WorkspaceSnapshot["designs"][number] = {
      design: {
        id: "des-stale-1",
        name: "Collar Aura",
        sku: "CA-01",
        category: "necklace",
        wholesalePriceMicros: toCostMicros(15_000),
        retailPriceMicros: toCostMicros(22_000),
        finishedStockQty: 3,
        localStockQty: 0,
        notes: "",
        createdAt: "2026-12-26T00:00:00.000Z",
        updatedAt: "2026-12-26T00:00:00.000Z",
        archivedAt: null,
      },
      recipe: [],
      photos: [],
      unitCostMicros: toCostMicros(5000),
      canBuild: 2,
    };
    const activeSale: WorkspaceSnapshot["sales"][number] = {
      id: "sal-stale-1",
      designId: "des-stale-1",
      designName: "Collar Aura",
      quantitySold: 1,
      channel: "wholesale",
      stockSource: "studio",
      commissionId: null,
      clientName: "",
      isCustom: false,
      unitPriceMicros: toCostMicros(15_000),
      totalRevenueMicros: toCostMicros(15_000),
      unitCostMicros: toCostMicros(5000),
      totalCostMicros: toCostMicros(5000),
      status: "active",
      notes: "",
      soldAt: "2026-12-26T14:00:00.000Z",
      voidedAt: null,
    };
    const voidedSale: WorkspaceSnapshot["sales"][number] = {
      ...activeSale,
      status: "voided",
      voidedAt: "2026-12-26T14:05:00.000Z",
    };

    const initialWs: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      serverNowIso: "2026-12-26T15:00:00.000Z",
      designs: [designStock],
      sales: [activeSale],
      salesMonthlyRollups: [
        {
          monthKey: "2026-12",
          channel: "wholesale",
          saleCount: 1,
          unitsSold: 1,
          revenueMicros: toCostMicros(15_000),
          costMicros: toCostMicros(5000),
        },
      ],
    };
    const refreshedWs: WorkspaceSnapshot = {
      ...initialWs,
      designs: [
        {
          ...designStock,
          design: { ...designStock.design, finishedStockQty: 4 },
        },
      ],
      sales: [voidedSale],
      salesMonthlyRollups: [],
    };

    let loadAttempt = 0;
    const staleRefreshCommands = Layer.mergeAll(
      ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer())),
      WorkspaceQuery.toLayer(() =>
        Effect.suspend(() => {
          loadAttempt += 1;
          if (loadAttempt === 1) return Effect.succeed(initialWs);
          if (loadAttempt === 2) return Effect.fail("HTTP 503 temporal");
          return Effect.succeed(refreshedWs);
        })
      ),
      VoidSaleCommand.toLayer(() =>
        Effect.succeed({ ok: true as const, message: "Venta anulada." })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("tab", { name: "Vendidas (1)" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: "Anular" }))
          .toExist();

        // Void sale uses two-step confirmation -> succeeds -> invalidates WorkspaceQuery -> attempt 2 fails (503)
        yield* play.click(HtmlLocator.role("button", { name: "Anular" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: "Mantener venta" }))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Sí, anular venta" })
        );
        yield* play
          .expect(
            Locator.text(
              "No pudimos actualizar los datos de tu taller. Reintentá antes de registrar cambios."
            )
          )
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Reintentar" }))
          .toExist();
        // Mutation actions are disabled while stale refresh is failed
        yield* play
          .expect(HtmlLocator.role("button", { name: "Anular" }))
          .toBeDisabled();

        // Clicking Reintentar runs attempt 3 -> succeeds, clears alert, updates UI
        yield* play.click(HtmlLocator.role("button", { name: "Reintentar" }));
        yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
        yield* play.expect(Locator.text("Anulada")).toExist();
        expect(loadAttempt).toBe(3);
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/stock" }),
            TestHost.layer(),
            TestClock.layer(),
            staleRefreshCommands
          )
        )
      )
    );

    // 3. Filtered sales: workspace reconciliation clears stale salesPageOverride immediately,
    //    failed filtered LoadSales shows error + Reintentar, and clearing filters resets override without LoadSalesCommand
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const story = (yield* Story.make(App, {
            route: AppRoute.Stock(),
          })).loaded("workspace", initialWs);

          // Optimistic overlays clear when WorkspaceQuery settles
          story.send(
            AppMessage.CompletedAddDesignType({
              ok: true,
              name: "Tobillera",
              customDesignTypes: ["Tobillera"],
              message: "Tipo guardado",
            })
          );
          expect(story.model.optimisticDesignTypes).toEqual(["Tobillera"]);

          // Filter to wholesale -> load active sale into salesPageOverride
          story.send(
            AppMessage.SelectedSalesChannelFilter({ channel: "wholesale" })
          );
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: story.model.salesRequestSeq,
            sales: [activeSale],
            hasMore: false,
            append: false,
          });
          expect(story.model.salesPageOverride?.sales[0]?.status).toBe(
            "active"
          );

          // WorkspaceQuery refreshes after void -> immediately clears stale override and overlays, then requests fresh filtered sales
          story.loaded("workspace", refreshedWs);
          expect(story.model.optimisticDesignTypes).toBeNull();
          expect(story.model.salesPageOverride).toBeNull();
          expect(story.model.salesLoading).toBeTruthy();

          // Filtered sales request fails -> records salesLoadError and keeps stale override cleared
          story.resolve(LoadSalesCommand, {
            ok: false,
            requestSeq: story.model.salesRequestSeq,
            message: "Error cargando ventas filtradas",
          });
          expect(story.model.salesLoadError).toBe(
            "Error cargando ventas filtradas"
          );
          expect(story.model.salesPageOverride).toBeNull();

          // RequestedRetrySales retries filtered fetch and recovers
          story.send(AppMessage.RequestedRetrySales());
          expect(story.model.salesLoadError).toBeNull();
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: story.model.salesRequestSeq,
            sales: [voidedSale],
            hasMore: false,
            append: false,
          });
          expect(story.model.salesPageOverride?.sales[0]?.status).toBe(
            "voided"
          );

          // Clearing back to "all" with no month resets salesPageOverride immediately without issuing LoadSalesCommand
          story.send(AppMessage.SelectedSalesChannelFilter({ channel: "all" }));
          expect(story.model.salesPageOverride).toBeNull();
          expect(story.pending).toHaveLength(0);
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

  it("keeps sell and stock-adjust modals closable with error and inline Retry when save and refresh both fail", async () => {
    const designEntry: WorkspaceSnapshot["designs"][number] = {
      design: {
        id: "des-modal-1",
        name: "Anillo Sol",
        sku: "AS-01",
        category: "ring",
        wholesalePriceMicros: toCostMicros(10_000),
        retailPriceMicros: toCostMicros(18_000),
        finishedStockQty: 3,
        localStockQty: 0,
        notes: "",
        createdAt: "2026-12-26T00:00:00.000Z",
        updatedAt: "2026-12-26T00:00:00.000Z",
        archivedAt: null,
      },
      recipe: [],
      photos: [],
      unitCostMicros: toCostMicros(4000),
      canBuild: 2,
    };
    const ws: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      serverNowIso: "2026-12-26T15:00:00.000Z",
      designs: [designEntry],
    };

    let attempt = 0;
    const offlineCommands = Layer.mergeAll(
      ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer())),
      WorkspaceQuery.toLayer(() =>
        Effect.suspend(() => {
          attempt += 1;
          if (attempt === 1) return Effect.succeed(ws);
          if (attempt === 2 || attempt === 3) {
            return Effect.fail("Sin conexión al servidor");
          }
          return Effect.succeed(ws);
        })
      ),
      RecordSaleCommand.toLayer(() =>
        Effect.succeed({
          ok: false as const,
          message: "No se pudo guardar la venta sin conexión.",
        })
      ),
      AdjustFinishedStockCommand.toLayer(() =>
        Effect.succeed({
          ok: false as const,
          message: "No se pudo ajustar el stock sin conexión.",
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("button", { name: "Vender" }));
        yield* play.click(
          HtmlLocator.role("button", { name: "Confirmar venta" })
        );

        const dialog = HtmlLocator.role("dialog", {
          name: "Vender Anillo Sol",
        });
        // Save error stays visible inside modal alongside the stale-refresh alert
        yield* play
          .expect(
            Locator.inside(
              dialog,
              Locator.text("No se pudo guardar la venta sin conexión.")
            )
          )
          .toExist();
        yield* play
          .expect(
            Locator.inside(
              dialog,
              Locator.text(
                "No pudimos actualizar los datos de tu taller. Reintentá antes de guardar."
              )
            )
          )
          .toExist();
        // Submit is disabled while stale, but Cerrar stays enabled so user is never trapped
        yield* play
          .expect(HtmlLocator.role("button", { name: "Confirmar venta" }))
          .toBeDisabled();
        yield* play
          .expect(
            Locator.inside(
              dialog,
              HtmlLocator.role("button", { name: "Cerrar" })
            )
          )
          .toBeDisabled(false);

        // Clicking Reintentar while still offline (attempt 3 fails) preserves the save error inside the dialog
        yield* play.click(
          Locator.inside(
            dialog,
            HtmlLocator.role("button", { name: "Reintentar" })
          )
        );
        yield* play
          .expect(
            Locator.inside(
              dialog,
              Locator.text("No se pudo guardar la venta sin conexión.")
            )
          )
          .toExist();
        expect(attempt).toBe(3);

        // Next Retry (attempt 4) recovers and clears the stale alert
        yield* play.click(
          Locator.inside(
            dialog,
            HtmlLocator.role("button", { name: "Reintentar" })
          )
        );
        yield* play
          .expect(
            Locator.text(
              "No pudimos actualizar los datos de tu taller. Reintentá antes de guardar."
            )
          )
          .toBeAbsent();
        expect(attempt).toBe(4);

        // Closing the sell modal works cleanly
        yield* play.click(
          Locator.inside(dialog, HtmlLocator.role("button", { name: "Cerrar" }))
        );
        yield* play.expect(dialog).toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/stock" }),
            TestHost.layer(),
            TestClock.layer(),
            offlineCommands
          )
        )
      )
    );

    // Also verify stock-adjust modal can be dismissed immediately during a failed refresh
    let adjustAttempt = 0;
    const adjustOfflineCommands = Layer.mergeAll(
      ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer())),
      WorkspaceQuery.toLayer(() =>
        Effect.suspend(() => {
          adjustAttempt += 1;
          if (adjustAttempt === 1) return Effect.succeed(ws);
          return Effect.fail("HTTP 503");
        })
      ),
      AdjustFinishedStockCommand.toLayer(() =>
        Effect.succeed({
          ok: false as const,
          message: "No se pudo ajustar el stock.",
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: "+ Ajustar stock" })
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar ajuste" })
        );
        const dialog = HtmlLocator.role("dialog", {
          name: "Ajustar stock terminado",
        });
        yield* play
          .expect(Locator.text("No se pudo ajustar el stock."))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar ajuste" }))
          .toBeDisabled();
        yield* play.click(
          Locator.inside(dialog, HtmlLocator.role("button", { name: "Cerrar" }))
        );
        yield* play.expect(dialog).toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/stock" }),
            TestHost.layer(),
            TestClock.layer(),
            adjustOfflineCommands
          )
        )
      )
    );
  });

  it("hides unfiltered fallback rows on failed filtered sales, retries pagination from last cursor, and drops late sales responses after refresh failure", async () => {
    const page1Direct = makeTestSaleRecord(
      "sal-d1",
      "direct",
      "2026-12-26T15:00:00.000Z"
    );
    const page1Wholesale = makeTestSaleRecord(
      "sal-w1",
      "wholesale",
      "2026-12-26T14:00:00.000Z"
    );
    const page2Wholesale = makeTestSaleRecord(
      "sal-w2",
      "wholesale",
      "2026-12-25T14:00:00.000Z"
    );
    const page3Wholesale = makeTestSaleRecord(
      "sal-w3",
      "wholesale",
      "2026-12-24T14:00:00.000Z"
    );

    const wsWithMore: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      serverNowIso: "2026-12-26T16:00:00.000Z",
      sales: [page1Direct, page1Wholesale],
      salesHasMore: true,
      salesMonthlyRollups: [
        {
          monthKey: "2026-12",
          channel: "direct",
          saleCount: 1,
          unitsSold: 1,
          revenueMicros: toCostMicros(12_000),
          costMicros: toCostMicros(4000),
        },
        {
          monthKey: "2026-12",
          channel: "wholesale",
          saleCount: 3,
          unitsSold: 3,
          revenueMicros: toCostMicros(36_000),
          costMicros: toCostMicros(12_000),
        },
      ],
    };

    // 1. Failed filtered sales load with base.salesHasMore: true must NOT render Cargar más ventas or unfiltered rows
    const failedFilterCommands = Layer.mergeAll(
      ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer())),
      WorkspaceQuery.toLayer(() => Effect.succeed(wsWithMore)),
      LoadSalesCommand.toLayer(({ requestSeq }) =>
        Effect.succeed({
          ok: false as const,
          requestSeq,
          message: "Error de red al filtrar ventas",
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("tab", { name: "Vendidas (4)" }));
        yield* play.click(HtmlLocator.role("button", { name: "A local" }));
        yield* play
          .expect(Locator.text("Error de red al filtrar ventas"))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Reintentar" }))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Cargar más ventas" }))
          .toBeAbsent();
        yield* play.expect(Locator.text("Pulsera Alba")).toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/stock" }),
            TestHost.layer(),
            TestClock.layer(),
            failedFilterCommands
          )
        )
      )
    );

    // 2. Retrying failed pagination preserves pages 1 & 2, passes page 2's cursor with append: true,
    //    clears the global error banner on recovery, and FailedWorkspaceRefresh invalidates late sales responses
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const story = (yield* Story.make(App, {
            route: AppRoute.Stock(),
          })).loaded("workspace", wsWithMore);

          // Load filtered page 1
          story.send(
            AppMessage.SelectedSalesChannelFilter({ channel: "wholesale" })
          );
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: story.model.salesRequestSeq,
            sales: [page1Wholesale],
            hasMore: true,
            append: false,
          });

          // Load page 2 -> succeeds
          story.send(AppMessage.RequestedLoadMoreSales());
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: story.model.salesRequestSeq,
            sales: [page2Wholesale],
            hasMore: true,
            append: true,
          });
          expect(story.model.salesPageOverride?.sales.map((s) => s.id)).toEqual(
            ["sal-w1", "sal-w2"]
          );

          // Load page 3 -> fails
          story.send(AppMessage.RequestedLoadMoreSales());
          story.resolve(LoadSalesCommand, {
            ok: false,
            requestSeq: story.model.salesRequestSeq,
            message: "Falló la página 3",
          });
          expect(story.model.salesRetryAppend).toBeTruthy();
          expect(Option.isSome(story.model.statusBanner)).toBeTruthy();

          // Retry must request page 3 using sal-w2 cursor with append: true
          story.send(AppMessage.RequestedRetrySales());
          const retryCmd = story.pending[0]?.command;
          expect(retryCmd?.args).toMatchObject({
            cursorId: "sal-w2",
            cursorSoldAt: page2Wholesale.soldAt,
            append: true,
          });
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: story.model.salesRequestSeq,
            sales: [page3Wholesale],
            hasMore: false,
            append: true,
          });
          expect(story.model.salesPageOverride?.sales.map((s) => s.id)).toEqual(
            ["sal-w1", "sal-w2", "sal-w3"]
          );
          expect(Option.isNone(story.model.statusBanner)).toBeTruthy();

          // Interrupted in-flight filtered LoadSalesCommand during FailedWorkspaceRefresh
          // sets salesLoadError (preventing false empty state) and drops late response
          story.send(
            AppMessage.SelectedSalesChannelFilter({ channel: "direct" })
          );
          const inFlightSeq = story.model.salesRequestSeq;
          expect(story.model.salesLoading).toBeTruthy();
          story.keepPending(LoadSalesCommand);
          story.send(AppMessage.FailedWorkspaceRefresh());
          expect(story.model.salesLoading).toBeFalsy();
          expect(story.model.salesLoadError).not.toBeNull();
          expect(story.model.salesRequestSeq).toBeGreaterThan(inFlightSeq);
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: inFlightSeq,
            sales: [page1Direct],
            hasMore: false,
            append: false,
          });
          expect(story.model.salesPageOverride).toBeNull();
          expect(story.model.salesLoadError).not.toBeNull();

          // Background filtered sales failure while a dialog is open preserves the dialog's save error
          story.send(
            AppMessage.OpenedFinishedStockAdjustModal({ designId: null })
          );
          story.send(
            AppMessage.CompletedMutation({
              ok: false,
              message: "No se pudo guardar el ajuste.",
              resetScope: "finishedStockAdjust",
            })
          );
          story.send(AppMessage.RequestedRetrySales());
          story.resolve(LoadSalesCommand, {
            ok: false,
            requestSeq: story.model.salesRequestSeq,
            message: "Falló la recarga de ventas en segundo plano",
          });
          expect(
            Option.match(story.model.statusBanner, {
              onNone: () => "",
              onSome: (b) => b.message,
            })
          ).toBe("No se pudo guardar el ajuste.");
          expect(story.model.salesLoadError).toBe(
            "Falló la recarga de ventas en segundo plano"
          );

          // Identical error message ("Failed to fetch") on both sales load and dialog save
          // still keeps the dialog save error intact when workspace refreshes
          story.send(AppMessage.RequestedRetrySales());
          story.resolve(LoadSalesCommand, {
            ok: false,
            requestSeq: story.model.salesRequestSeq,
            message: "Failed to fetch",
          });
          story.send(
            AppMessage.CompletedMutation({
              ok: false,
              message: "Failed to fetch",
              resetScope: "finishedStockAdjust",
            })
          );
          story.loaded("workspace", {
            ...wsWithMore,
            serverNowIso: "2026-12-26T16:05:00.000Z",
          });
          story.resolve(LoadSalesCommand, {
            ok: true,
            requestSeq: story.model.salesRequestSeq,
            sales: [page1Direct],
            hasMore: false,
            append: false,
          });
          expect(
            Option.match(story.model.statusBanner, {
              onNone: () => "",
              onSome: (b) => b.message,
            })
          ).toBe("Failed to fetch");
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

  it("renders accumulated net profit hero card, local consignment section, Encargos tab, and expense modal", async () => {
    const ws: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      serverNowIso: "2026-12-27T15:00:00.000Z",
      materials: [
        {
          id: "mat-ui-1",
          name: "Perla 6mm",
          category: "pearl",
          supplierName: "Once",
          supplierCode: "P6",
          unit: "pcs",
          stockQtyMillis: toQtyMillis(80),
          lowStockThresholdMillis: toQtyMillis(10),
          currentUnitCostMicros: toCostMicros(300),
          currency: "ARS",
          notes: "",
          photoUrl: null,
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
          archivedAt: null,
        },
      ],
      designs: [
        {
          design: {
            id: "des-ui-1",
            name: "Collar Perla Barroca",
            sku: "CPB-1",
            category: "necklace",
            wholesalePriceMicros: toCostMicros(18_000),
            retailPriceMicros: toCostMicros(28_000),
            finishedStockQty: 4,
            localStockQty: 3,
            notes: "",
            createdAt: "2026-12-01T00:00:00.000Z",
            updatedAt: "2026-12-01T00:00:00.000Z",
            archivedAt: null,
          },
          recipe: [],
          photos: [],
          unitCostMicros: toCostMicros(6000),
          canBuild: 5,
        },
      ],
      salesMonthlyRollups: [
        {
          monthKey: "2026-12",
          channel: "direct",
          saleCount: 2,
          unitsSold: 2,
          revenueMicros: toCostMicros(56_000),
          costMicros: toCostMicros(12_000),
        },
        {
          monthKey: "2026-12",
          channel: "wholesale",
          saleCount: 1,
          unitsSold: 2,
          revenueMicros: toCostMicros(36_000),
          costMicros: toCostMicros(12_000),
        },
      ],
      salesDailyProfitSeries: [
        {
          dayKey: "2026-12-10",
          monthKey: "2026-12",
          soldQty: 2,
          directRevenueMicros: toCostMicros(56_000),
          directCostMicros: toCostMicros(12_000),
          wholesaleRevenueMicros: 0,
          wholesaleCostMicros: 0,
        },
        {
          dayKey: "2026-12-20",
          monthKey: "2026-12",
          soldQty: 2,
          directRevenueMicros: 0,
          directCostMicros: 0,
          wholesaleRevenueMicros: toCostMicros(36_000),
          wholesaleCostMicros: toCostMicros(12_000),
        },
      ],
      expensesMonthlyRollups: [
        {
          monthKey: "2026-12",
          expenseCount: 1,
          totalAmountMicros: toCostMicros(8000),
        },
      ],
      expensesDailySeries: [
        {
          dayKey: "2026-12-15",
          monthKey: "2026-12",
          totalAmountMicros: toCostMicros(8000),
        },
      ],
      materialPurchasesMonthlyRollups: [
        {
          monthKey: "2026-12",
          purchaseCount: 1,
          totalCostMicros: toCostMicros(40_000),
        },
      ],
      commissions: [
        {
          id: "com-ui-1",
          clientName: "Martina G.",
          kind: "custom",
          designId: null,
          title: "Pulsera piedra verde",
          quantity: 1,
          unitPriceMicros: toCostMicros(24_000),
          totalPriceMicros: toCostMicros(24_000),
          estimatedCostMicros: toCostMicros(7000),
          builtCostMicros: toCostMicros(7000),
          materialsDeducted: true,
          status: "ready",
          saleId: null,
          notes: "17 cm",
          createdAt: "2026-12-25T00:00:00.000Z",
          readyAt: "2026-12-26T00:00:00.000Z",
          deliveredAt: null,
          cancelledAt: null,
          materials: [],
        },
      ],
      expenses: [
        {
          id: "exp-ui-1",
          title: "Bolsitas",
          amountMicros: toCostMicros(8000),
          category: "packaging",
          notes: "",
          incurredAt: "2026-12-15T00:00:00.000Z",
          status: "active",
          voidedAt: null,
        },
      ],
    };

    const layer = Layer.mergeAll(
      Router.memory({ routes: AppRoute, url: "/stock" }),
      TestHost.layer(),
      TestClock.layer(),
      ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer(ws)))
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.expect(Locator.text("+$60.000")).toExist();
        yield* play.expect(Locator.text("En el local (3)")).toExist();
        yield* play
          .expect(Locator.text("Compras de insumos: $40.000"))
          .toExist();

        yield* play.click(HtmlLocator.role("button", { name: "Se vendió" }));
        yield* play.expect(Locator.text("3 disponibles en el local")).toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Cerrar" }));

        yield* play.click(HtmlLocator.role("tab", { name: "Encargos (1)" }));
        yield* play.expect(Locator.text("Martina G.")).toExist();
        yield* play.expect(Locator.text("Pulsera piedra verde")).toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Entregar y cobrar" }))
          .toExist();

        yield* play.click(HtmlLocator.role("button", { name: "+ Encargo" }));
        const commDialog = HtmlLocator.role("dialog", {
          name: "Nuevo encargo",
        });
        yield* play
          .expect(
            Locator.inside(commDialog, Locator.text("Modelo del catálogo"))
          )
          .toExist();
        yield* play
          .expect(Locator.inside(commDialog, Locator.text("A medida")))
          .toExist();
        yield* play
          .expect(Locator.inside(commDialog, Locator.text("Seña")))
          .toBeAbsent();
        yield* play
          .expect(Locator.inside(commDialog, Locator.text("Fecha de entrega")))
          .toBeAbsent();
        yield* play.click(
          Locator.inside(
            commDialog,
            HtmlLocator.role("button", { name: "Cerrar" })
          )
        );

        yield* play.click(HtmlLocator.role("button", { name: "+ Gasto" }));
        yield* play
          .expect(HtmlLocator.role("dialog", { name: "Registrar gasto extra" }))
          .toExist();
      }).pipe(Effect.scoped, Effect.provide(layer))
    );
  });

  it("shows save error and stale refresh alert inside expense modal and reconciles failed batch transfers on refresh", async () => {
    const ws: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      serverNowIso: "2026-12-27T15:00:00.000Z",
    };
    let attempts = 0;
    const offlineLayer = Layer.mergeAll(
      Router.memory({ routes: AppRoute, url: "/stock" }),
      TestHost.layer(),
      TestClock.layer(),
      ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer(ws))),
      WorkspaceQuery.toLayer(() =>
        Effect.suspend(() => {
          attempts += 1;
          if (attempts === 1) return Effect.succeed(ws);
          return Effect.fail("Sin conexión");
        })
      ),
      CreateExpenseCommand.toLayer(() =>
        Effect.succeed({
          ok: false as const,
          message: "No se pudo guardar el gasto.",
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("button", { name: "+ Gasto" }));
        const dialog = HtmlLocator.role("dialog", {
          name: "Registrar gasto extra",
        });
        yield* play.type(
          Locator.inside(
            dialog,
            HtmlLocator.placeholder("Ej: Bolsitas y tarjetas, envío moto...")
          ),
          "Bolsitas"
        );
        yield* play.type(
          Locator.inside(dialog, HtmlLocator.placeholder("Ej: 18000")),
          "5000"
        );
        yield* play.click(
          Locator.inside(
            dialog,
            HtmlLocator.role("button", { name: "Guardar gasto" })
          )
        );
        yield* play
          .expect(
            Locator.inside(dialog, Locator.text("No se pudo guardar el gasto."))
          )
          .toExist();
        yield* play
          .expect(
            Locator.inside(
              dialog,
              HtmlLocator.role("button", { name: "Guardar gasto" })
            )
          )
          .toBeDisabled();
      }).pipe(Effect.scoped, Effect.provide(offlineLayer))
    );

    // Reconcile batch transfer selections when a refresh drops one design to 0 stock
    const d1: WorkspaceSnapshot["designs"][number] = {
      design: {
        id: "des-tr-1",
        name: "Collar A",
        sku: "A-1",
        category: "Collares",
        wholesalePriceMicros: toCostMicros(10_000),
        retailPriceMicros: toCostMicros(15_000),
        finishedStockQty: 2,
        localStockQty: 0,
        notes: "",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        archivedAt: null,
      },
      recipe: [],
      photos: [],
      unitCostMicros: toCostMicros(3000),
      canBuild: 0,
    };
    const d2: WorkspaceSnapshot["designs"][number] = {
      ...d1,
      design: {
        ...d1.design,
        id: "des-tr-2",
        name: "Collar B",
        sku: "B-1",
        finishedStockQty: 3,
      },
    };
    const wsBefore: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      serverNowIso: "2026-12-27T15:00:00.000Z",
      designs: [d1, d2],
    };
    const wsAfterRefresh: WorkspaceSnapshot = {
      ...wsBefore,
      designs: [{ ...d1, design: { ...d1.design, finishedStockQty: 0 } }, d2],
    };

    await Effect.runPromise(
      Effect.gen(function* () {
        const story = (yield* Story.make(App, {
          route: AppRoute.Stock(),
        })).loaded("workspace", wsBefore);
        story.send(
          AppMessage.OpenedLocalTransferModal({ direction: "to_local" })
        );
        story.send(
          AppMessage.UpdatedLocalTransferQty({
            designId: "des-tr-1",
            value: "2",
          })
        );
        story.send(
          AppMessage.UpdatedLocalTransferQty({
            designId: "des-tr-2",
            value: "1",
          })
        );
        story.loaded("workspace", wsAfterRefresh);
        expect(
          story.model.localTransferForm.quantities["des-tr-1"]
        ).toBeUndefined();
        expect(story.model.localTransferForm.quantities["des-tr-2"]).toBe("1");
      }).pipe(Effect.scoped)
    );
  });

  it("deletes unused materials directly and guides replacement on same-unit, overlap, and unit-change deletes", async () => {
    const unusedMat = {
      ...pearl,
      id: "mat-unused",
      name: "Dije estrella",
      category: "charm" as const,
      supplierCode: "DJ-01",
    };
    const sameUnitReplacement = {
      ...pearl,
      id: "mat-pearl-v2",
      name: "Perla cultivada 6 mm",
      supplierCode: "PRL-V2",
      currentUnitCostMicros: toCostMicros(200),
    };
    const diffUnitReplacement = {
      ...pearl,
      id: "mat-chain-cm",
      name: "Cadena rolo",
      category: "chain" as const,
      unit: "cm" as const,
      supplierCode: "CAD-01",
      stockQtyMillis: toQtyMillis(200),
      currentUnitCostMicros: toCostMicros(80),
    };

    // 1. Unused material keeps direct confirmation ("Sí, eliminar")
    const unusedCommands = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once Perlas"],
          materials: [unusedMat, pearl],
          designs: [
            {
              design: {
                id: "des-u",
                name: "Collar Perla",
                sku: "",
                category: "necklace",
                wholesalePriceMicros: null,
                retailPriceMicros: toCostMicros(20_000),
                finishedStockQty: 0,
                localStockQty: 0,
                notes: "",
                createdAt: "2026-12-13T00:00:00.000Z",
                updatedAt: "2026-12-13T00:00:00.000Z",
                archivedAt: null,
              },
              recipe: [
                {
                  designId: "des-u",
                  materialId: pearl.id,
                  qtyPerUnitMillis: toQtyMillis(10),
                  notes: "",
                },
              ],
              photos: [],
              unitCostMicros: toCostMicros(1500),
              canBuild: 8,
            },
          ],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Dije estrella/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sí, eliminar" }))
          .toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Sí, eliminar" }));
        yield* play
          .expect(Locator.text("Insumo «Dije estrella» eliminado."))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: /Dije estrella/u }))
          .toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            unusedCommands
          )
        )
      )
    );

    // 2. Same-unit replacement with overlap merge note
    const overlapCommands = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once Perlas"],
          materials: [pearl, sameUnitReplacement],
          designs: [
            {
              design: {
                id: "des-ov",
                name: "Collar Doble Perla",
                sku: "",
                category: "necklace",
                wholesalePriceMicros: null,
                retailPriceMicros: toCostMicros(28_000),
                finishedStockQty: 0,
                localStockQty: 0,
                notes: "",
                createdAt: "2026-12-13T00:00:00.000Z",
                updatedAt: "2026-12-13T00:00:00.000Z",
                archivedAt: null,
              },
              recipe: [
                {
                  designId: "des-ov",
                  materialId: pearl.id,
                  qtyPerUnitMillis: toQtyMillis(10),
                  notes: "",
                },
                {
                  designId: "des-ov",
                  materialId: sameUnitReplacement.id,
                  qtyPerUnitMillis: toQtyMillis(4),
                  notes: "",
                },
              ],
              photos: [],
              unitCostMicros: toCostMicros(2300),
              canBuild: 8,
            },
          ],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla de río 6 mm/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));

        yield* play.click(
          HtmlLocator.role("button", { name: "Reemplazar y eliminar" })
        );
        yield* play
          .expect(
            Locator.text("Elegí un insumo de la lista para reemplazarlo.")
          )
          .toExist();

        const picker = HtmlLocator.role("combobox", {
          name: "Insumo de reemplazo",
        });
        yield* play.type(picker, "cultivada");
        yield* play.click(
          HtmlLocator.role("option", { name: /Perla cultivada 6 mm/u })
        );
        yield* play
          .expect(
            Locator.text(
              "«Collar Doble Perla» ya usa «Perla cultivada 6 mm»: las cantidades se van a sumar."
            )
          )
          .toExist();

        yield* play.click(
          HtmlLocator.role("button", { name: "Reemplazar y eliminar" })
        );
        yield* play
          .expect(
            Locator.text(
              "Reemplazamos «Perla de río 6 mm» por «Perla cultivada 6 mm» en 1 modelo y lo eliminamos."
            )
          )
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: /Perla de río 6 mm/u }))
          .toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            overlapCommands
          )
        )
      )
    );

    // 3. Different-unit replacement (pcs -> cm) prompts for per-design quantity
    const diffUnitCommands = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once Perlas"],
          materials: [pearl, diffUnitReplacement],
          designs: [
            {
              design: {
                id: "des-diff",
                name: "Pulsera Mix",
                sku: "",
                category: "bracelet",
                wholesalePriceMicros: null,
                retailPriceMicros: toCostMicros(16_000),
                finishedStockQty: 0,
                localStockQty: 0,
                notes: "",
                createdAt: "2026-12-13T00:00:00.000Z",
                updatedAt: "2026-12-13T00:00:00.000Z",
                archivedAt: null,
              },
              recipe: [
                {
                  designId: "des-diff",
                  materialId: pearl.id,
                  qtyPerUnitMillis: toQtyMillis(8),
                  notes: "",
                },
              ],
              photos: [],
              unitCostMicros: toCostMicros(1200),
              canBuild: 10,
            },
          ],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla de río 6 mm/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));

        const picker = HtmlLocator.role("combobox", {
          name: "Insumo de reemplazo",
        });
        yield* play.type(picker, "cadena");
        yield* play.click(HtmlLocator.role("option", { name: /Cadena rolo/u }));
        const qtyInput = HtmlLocator.role("spinbutton", {
          name: "Cantidad de Cadena rolo para Pulsera Mix",
        });
        yield* play.expect(qtyInput).toExist();

        yield* play.click(
          HtmlLocator.role("button", { name: "Reemplazar y eliminar" })
        );
        yield* play
          .expect(
            Locator.text(
              "Indicá una cantidad válida de «Cadena rolo» para «Pulsera Mix»."
            )
          )
          .toExist();

        yield* play.type(qtyInput, "18");
        yield* play.click(
          HtmlLocator.role("button", { name: "Reemplazar y eliminar" })
        );
        yield* play
          .expect(
            Locator.text(
              "Reemplazamos «Perla de río 6 mm» por «Cadena rolo» en 1 modelo y lo eliminamos."
            )
          )
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: /Perla de río 6 mm/u }))
          .toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            diffUnitCommands
          )
        )
      )
    );

    // 4. Sub-milli decimal ("0.0004") is rejected client-side in Spanish
    const tinyQtyCommands = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once Perlas"],
          materials: [pearl, diffUnitReplacement],
          designs: [
            {
              design: {
                id: "des-tiny",
                name: "Pulsera Tiny",
                sku: "",
                category: "bracelet",
                wholesalePriceMicros: null,
                retailPriceMicros: toCostMicros(16_000),
                finishedStockQty: 0,
                localStockQty: 0,
                notes: "",
                createdAt: "2026-12-13T00:00:00.000Z",
                updatedAt: "2026-12-13T00:00:00.000Z",
                archivedAt: null,
              },
              recipe: [
                {
                  designId: "des-tiny",
                  materialId: pearl.id,
                  qtyPerUnitMillis: toQtyMillis(8),
                  notes: "",
                },
              ],
              photos: [],
              unitCostMicros: toCostMicros(1200),
              canBuild: 10,
            },
          ],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla de río 6 mm/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));

        const picker = HtmlLocator.role("combobox", {
          name: "Insumo de reemplazo",
        });
        yield* play.type(picker, "cadena");
        yield* play.click(HtmlLocator.role("option", { name: /Cadena rolo/u }));
        const qtyInput = HtmlLocator.role("spinbutton", {
          name: "Cantidad de Cadena rolo para Pulsera Tiny",
        });
        yield* play.type(qtyInput, "0.0004");
        yield* play.click(
          HtmlLocator.role("button", { name: "Reemplazar y eliminar" })
        );
        yield* play
          .expect(
            Locator.text(
              "Indicá una cantidad válida de «Cadena rolo» para «Pulsera Tiny»."
            )
          )
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: /Perla de río 6 mm/u }))
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            tinyQtyCommands
          )
        )
      )
    );

    // 5. Open recipe editor closes on replacement so returning to the Design shows the swapped Material
    const staleDraftCommands = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          suppliers: ["Once Perlas"],
          materials: [pearl, sameUnitReplacement],
          designs: [
            {
              design: {
                id: "des-stale",
                name: "Collar Stale",
                sku: "",
                category: "necklace",
                wholesalePriceMicros: null,
                retailPriceMicros: toCostMicros(28_000),
                finishedStockQty: 0,
                localStockQty: 0,
                notes: "",
                createdAt: "2026-12-13T00:00:00.000Z",
                updatedAt: "2026-12-13T00:00:00.000Z",
                archivedAt: null,
              },
              recipe: [
                {
                  designId: "des-stale",
                  materialId: pearl.id,
                  qtyPerUnitMillis: toQtyMillis(10),
                  notes: "",
                },
              ],
              photos: [],
              unitCostMicros: toCostMicros(1500),
              canBuild: 8,
            },
          ],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Collar Stale/u })
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Editar materiales" })
        );
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar materiales" }))
          .toExist();

        yield* play.click(
          HtmlLocator.role("button", { name: /Perla de río 6 mm/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));
        const picker = HtmlLocator.role("combobox", {
          name: "Insumo de reemplazo",
        });
        yield* play.type(picker, "cultivada");
        yield* play.click(
          HtmlLocator.role("option", { name: /Perla cultivada 6 mm/u })
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Reemplazar y eliminar" })
        );
        yield* play
          .expect(
            Locator.text(
              "Reemplazamos «Perla de río 6 mm» por «Perla cultivada 6 mm» en 1 modelo y lo eliminamos."
            )
          )
          .toExist();

        const router = yield* Router.Router;
        yield* router.push(AppRoute.Designs());
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar materiales" }))
          .toBeAbsent();
        yield* play.expect(Locator.text("Perla cultivada 6 mm")).toExist();
        yield* play.expect(Locator.text("mat-pearl")).toBeAbsent();
        yield* play.click(
          HtmlLocator.role("button", { name: "Editar materiales" })
        );
        yield* play.expect(Locator.text("Perla cultivada 6 mm (u.)")).toExist();
        yield* play.expect(Locator.text("mat-pearl")).toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            staleDraftCommands
          )
        )
      )
    );
  });

  it("preserves unrelated new Design drafts while invalidating drafts referencing a deleted Material", async () => {
    const unusedCharm = {
      ...pearl,
      id: "mat-unused",
      name: "Dije estrella",
      category: "charm" as const,
      supplierCode: "DJ-01",
    };
    const makeDraftCommands = () =>
      ClaspCommandsLayer.pipe(
        Layer.provide(
          ClaspClient.testLayer({
            suppliers: ["Once Perlas"],
            materials: [pearl, unusedCharm],
            designs: [],
          })
        )
      );

    // 1. Unrelated draft stays intact and saves cleanly
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        const router = yield* Router.Router;
        yield* play.click(HtmlLocator.role("button", { name: "+ Nuevo" }));
        yield* play.type(
          HtmlLocator.role("textbox", { name: "Nombre del modelo" }),
          "Collar Brisa"
        );
        const picker = HtmlLocator.role("combobox", {
          name: "Insumo para agregar",
        });
        yield* play.type(picker, "perla");
        yield* play.click(
          HtmlLocator.role("option", { name: /Perla de río 6 mm/u })
        );
        yield* play.type(
          HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" }),
          "10"
        );
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play.expect(Locator.text("Costo: $1.500")).toExist();

        yield* router.push(AppRoute.Materials());
        yield* play.click(
          HtmlLocator.role("button", { name: /Dije estrella/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));
        yield* play.click(HtmlLocator.role("button", { name: "Sí, eliminar" }));
        yield* play
          .expect(Locator.text("Insumo «Dije estrella» eliminado."))
          .toExist();

        yield* router.push(AppRoute.Designs());
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar modelo" }))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("textbox", { name: "Nombre del modelo" }))
          .toHaveValue("Collar Brisa");
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", {
              name: "Cantidad de Perla de río 6 mm",
            })
          )
          .toHaveValue("10");
        yield* play.expect(Locator.text("Costo: $1.500")).toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar modelo" })
        );
        yield* play
          .expect(Locator.text("Modelo «Collar Brisa» guardado."))
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            makeDraftCommands()
          )
        )
      )
    );

    // 2. Draft containing deleted Material in recipeLines is cleared
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        const router = yield* Router.Router;
        yield* play.click(HtmlLocator.role("button", { name: "+ Nuevo" }));
        yield* play.type(
          HtmlLocator.role("textbox", { name: "Nombre del modelo" }),
          "Collar Dije"
        );
        const picker = HtmlLocator.role("combobox", {
          name: "Insumo para agregar",
        });
        yield* play.type(picker, "estrella");
        yield* play.click(
          HtmlLocator.role("option", { name: /Dije estrella/u })
        );
        yield* play.type(
          HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" }),
          "2"
        );
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));

        yield* router.push(AppRoute.Materials());
        yield* play.click(
          HtmlLocator.role("button", { name: /Dije estrella/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));
        yield* play.click(HtmlLocator.role("button", { name: "Sí, eliminar" }));

        yield* router.push(AppRoute.Designs());
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar modelo" }))
          .toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            makeDraftCommands()
          )
        )
      )
    );

    // 3. Pending picker selection of deleted Material clears only the picker
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        const router = yield* Router.Router;
        yield* play.click(HtmlLocator.role("button", { name: "+ Nuevo" }));
        yield* play.type(
          HtmlLocator.role("textbox", { name: "Nombre del modelo" }),
          "Collar Pendiente"
        );
        const picker = HtmlLocator.role("combobox", {
          name: "Insumo para agregar",
        });
        yield* play.type(picker, "perla");
        yield* play.click(
          HtmlLocator.role("option", { name: /Perla de río 6 mm/u })
        );
        yield* play.type(
          HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" }),
          "4"
        );
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));

        yield* play.type(picker, "estrella");
        yield* play.click(
          HtmlLocator.role("option", { name: /Dije estrella/u })
        );
        yield* play.expect(picker).toHaveValue("Dije estrella (u.)");

        yield* router.push(AppRoute.Materials());
        yield* play.click(
          HtmlLocator.role("button", { name: /Dije estrella/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));
        yield* play.click(HtmlLocator.role("button", { name: "Sí, eliminar" }));

        yield* router.push(AppRoute.Designs());
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar modelo" }))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("textbox", { name: "Nombre del modelo" }))
          .toHaveValue("Collar Pendiente");
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", {
              name: "Cantidad de Perla de río 6 mm",
            })
          )
          .toHaveValue("4");
        yield* play
          .expect(HtmlLocator.role("combobox", { name: "Insumo para agregar" }))
          .toHaveValue("");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            makeDraftCommands()
          )
        )
      )
    );
  });

  it("confirms destructive actions inline and keeps records when cancelled", async () => {
    const sampleMat: WorkspaceSnapshot["materials"][number] = {
      id: "mat-c-1",
      name: "Perla 6 mm",
      category: "pearl",
      supplierName: "Once",
      supplierCode: "P6",
      unit: "pcs",
      stockQtyMillis: toQtyMillis(100),
      lowStockThresholdMillis: toQtyMillis(10),
      currentUnitCostMicros: toCostMicros(100),
      currency: "ARS",
      notes: "",
      photoUrl: null,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      archivedAt: null,
    };
    const sampleDesign: WorkspaceSnapshot["designs"][number] = {
      design: {
        id: "des-c-1",
        name: "Collar Brisa",
        sku: "CB-1",
        category: "necklace",
        wholesalePriceMicros: toCostMicros(15_000),
        retailPriceMicros: toCostMicros(25_000),
        finishedStockQty: 2,
        localStockQty: 0,
        notes: "",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        archivedAt: null,
      },
      recipe: [],
      photos: [
        {
          id: "pho-c-1",
          designId: "des-c-1",
          mimeType: "image/jpeg",
          sortOrder: 0,
          url: "/api/design-photos/pho-c-1",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      unitCostMicros: toCostMicros(1000),
      canBuild: 0,
    };
    const sampleCommission: WorkspaceSnapshot["commissions"][number] = {
      id: "com-c-1",
      clientName: "Martina G.",
      kind: "custom",
      designId: null,
      title: "Pulsera piedra verde",
      quantity: 1,
      unitPriceMicros: toCostMicros(20_000),
      totalPriceMicros: toCostMicros(20_000),
      estimatedCostMicros: toCostMicros(5000),
      builtCostMicros: toCostMicros(5000),
      materialsDeducted: true,
      status: "ready",
      saleId: null,
      notes: "",
      createdAt: "2026-12-20T12:00:00.000Z",
      readyAt: "2026-12-20T13:00:00.000Z",
      deliveredAt: null,
      cancelledAt: null,
      materials: [],
    };
    const sampleSale: WorkspaceSnapshot["sales"][number] = {
      id: "sal-c-1",
      designId: "des-c-1",
      designName: "Collar Brisa",
      quantitySold: 1,
      channel: "direct",
      stockSource: "studio",
      commissionId: null,
      clientName: "Sofi",
      isCustom: false,
      unitPriceMicros: toCostMicros(25_000),
      totalRevenueMicros: toCostMicros(25_000),
      unitCostMicros: toCostMicros(1000),
      totalCostMicros: toCostMicros(1000),
      status: "active",
      notes: "",
      soldAt: "2026-12-20T15:00:00.000Z",
      voidedAt: null,
    };
    const sampleExpense: WorkspaceSnapshot["expenses"][number] = {
      id: "exp-c-1",
      title: "Bolsitas",
      amountMicros: toCostMicros(8000),
      category: "packaging",
      notes: "",
      incurredAt: "2026-12-20T16:00:00.000Z",
      status: "active",
      voidedAt: null,
    };

    const cmds = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          serverNowIso: "2026-12-21T12:00:00.000Z",
          materials: [sampleMat],
          designs: [sampleDesign],
          commissions: [sampleCommission],
          sales: [sampleSale],
          expenses: [sampleExpense],
          salesMonthlyRollups: [
            {
              monthKey: "2026-12",
              channel: "direct",
              saleCount: 1,
              unitsSold: 1,
              revenueMicros: toCostMicros(25_000),
              costMicros: toCostMicros(1000),
            },
          ],
        })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        // Commission cancel inline confirmation
        yield* play.click(HtmlLocator.role("tab", { name: "Encargos (1)" }));
        yield* play.click(
          HtmlLocator.role("button", { name: "Cancelar encargo" })
        );
        yield* play
          .expect(
            Locator.text(
              "¿Cancelás este encargo? Los insumos descontados vuelven al stock."
            )
          )
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Mantener encargo" })
        );
        yield* play.expect(Locator.text("Pulsera piedra verde")).toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Cancelar encargo" })
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Sí, cancelar encargo" })
        );
        yield* play
          .expect(Locator.text("Encargo «Test Commission» cancelado."))
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sí, cancelar encargo" }))
          .toBeAbsent();

        // Sale void & Expense delete inline confirmation
        yield* play.click(HtmlLocator.role("tab", { name: "Vendidas (1)" }));
        yield* play.click(HtmlLocator.role("button", { name: "Anular" }));
        yield* play
          .expect(Locator.text("¿Anulás esta venta? Vuelve 1 pieza al taller."))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Mantener venta" })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));
        yield* play
          .expect(Locator.text("¿Eliminás el gasto «Bolsitas»?"))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Mantener gasto" })
        );
        yield* play.expect(Locator.text("Bolsitas")).toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Eliminar" }));
        yield* play.click(
          HtmlLocator.role("button", { name: "Sí, eliminar gasto" })
        );
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sí, eliminar gasto" }))
          .toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/stock" }),
            TestHost.layer(),
            TestClock.layer(),
            cmds
          )
        )
      )
    );

    // Design photo delete inline confirmation + unit display in recipe picker
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Collar Brisa/u })
        );
        yield* play.click(
          HtmlLocator.role("button", {
            name: "Eliminar foto 1 de Collar Brisa",
          })
        );
        yield* play
          .expect(Locator.text("¿Seguro que querés eliminar la foto 1?"))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Mantener foto" })
        );
        yield* play
          .expect(
            HtmlLocator.role("button", {
              name: "Eliminar foto 1 de Collar Brisa",
            })
          )
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", {
            name: "Eliminar foto 1 de Collar Brisa",
          })
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Sí, eliminar foto" })
        );
        yield* play.expect(Locator.text("Foto eliminada.")).toExist();

        // Recipe picker shows unit beside quantity after selecting a material
        yield* play.click(
          HtmlLocator.role("button", { name: "Cargar materiales" })
        );
        yield* play.click(
          HtmlLocator.role("combobox", { name: "Insumo para agregar" })
        );
        yield* play.click(HtmlLocator.role("option", { name: /Perla 6 mm/u }));
        yield* play.expect(Locator.text("u.")).toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            cmds
          )
        )
      )
    );
  });

  it("provides recovery actions for zero search, empty shopping list, loading sales, 404, and login privacy", async () => {
    const emptyCmds = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          materials: [
            {
              id: "mat-r-1",
              name: "Cadena dorada",
              category: "chain",
              supplierName: "Once",
              supplierCode: "CD-1",
              unit: "cm",
              stockQtyMillis: toQtyMillis(200),
              lowStockThresholdMillis: toQtyMillis(10),
              currentUnitCostMicros: toCostMicros(50),
              currency: "ARS",
              notes: "",
              photoUrl: null,
              createdAt: "2026-12-01T00:00:00.000Z",
              updatedAt: "2026-12-01T00:00:00.000Z",
              archivedAt: null,
            },
          ],
          designs: [
            {
              design: {
                id: "des-r-1",
                name: "Collar Sol",
                sku: "CS-1",
                category: "necklace",
                wholesalePriceMicros: null,
                retailPriceMicros: toCostMicros(10_000),
                finishedStockQty: 0,
                localStockQty: 0,
                notes: "",
                createdAt: "2026-12-01T00:00:00.000Z",
                updatedAt: "2026-12-01T00:00:00.000Z",
                archivedAt: null,
              },
              recipe: [],
              photos: [],
              unitCostMicros: 0,
              canBuild: 0,
            },
          ],
        })
      )
    );

    // 404 shows empathetic copy and 4 main navigation links
    const notFoundRendered = await Effect.runPromise(
      ssr(App, Router.props(AppRoute), { budget: "300 millis" }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/no-existe" }),
            TestHost.layer(),
            TestClock.layer(),
            emptyCmds
          )
        )
      )
    );
    expect(notFoundRendered.html).toContain("No encontramos esta pantalla");
    expect(notFoundRendered.html).toContain("Ir a Hacer");
    expect(notFoundRendered.html).toContain("Stock");
    expect(notFoundRendered.html).toContain("Insumos");
    expect(notFoundRendered.html).toContain("Modelos");

    // Login renders OAuth privacy reassurance when signed out, and logout form when signed in
    const anonLoginCmds = ClaspCommandsLayer.pipe(
      Layer.provide(ClaspClient.testLayer({ user: null }))
    );
    const loginRendered = await Effect.runPromise(
      ssr(App, Router.props(AppRoute), { budget: "300 millis" }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/login" }),
            TestHost.layer(),
            TestClock.layer(),
            anonLoginCmds
          )
        )
      )
    );
    expect(loginRendered.html).toContain(
      "Usamos tu cuenta de Google solo para confirmar tu identidad. Nunca publicamos ni accedemos a tus archivos."
    );
    expect(loginRendered.html).toContain("en este dispositivo");
    expect(loginRendered.html).not.toContain('action="/auth/logout"');

    let wsLoadsOnLogin = 0;
    const signedInLoginCmds = Layer.merge(
      ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer())),
      WorkspaceQuery.toLayer(() =>
        Effect.sync(() => {
          wsLoadsOnLogin += 1;
          return EMPTY_WORKSPACE;
        })
      )
    );
    const signedInRendered = await Effect.runPromise(
      ssr(App, Router.props(AppRoute), { budget: "300 millis" }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/login" }),
            TestHost.layer(),
            TestClock.layer(),
            signedInLoginCmds
          )
        )
      )
    );
    expect(wsLoadsOnLogin).toBe(0);
    expect(signedInRendered.html).toContain("Ingresaste como");
    expect(signedInRendered.html).toContain('method="post"');
    expect(signedInRendered.html).toContain('action="/auth/logout"');
    expect(signedInRendered.html).toContain("Cerrar sesión");

    // Insumos zero-search recovery + empty Lista de compras hides Ver qué comprar
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("button", { name: "Stock bajo" }));
        yield* play.type(
          HtmlLocator.role("searchbox", { name: "Buscar insumo" }),
          "zzzz"
        );
        yield* play
          .expect(
            Locator.text(
              "No encontramos insumos con stock bajo para esa búsqueda."
            )
          )
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Limpiar búsqueda" })
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Ver todos los insumos" })
        );
        yield* play.expect(Locator.text("Cadena dorada")).toExist();

        yield* play.click(
          HtmlLocator.role("button", { name: "Lista de compras" })
        );
        yield* play
          .expect(HtmlLocator.role("button", { name: "Ver qué comprar" }))
          .toBeAbsent();
        yield* play
          .expect(HtmlLocator.role("link", { name: "Ir a Modelos" }))
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            emptyCmds
          )
        )
      )
    );

    // Modelos shelves + category grid zero-search recovery
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.type(
          HtmlLocator.role("searchbox", { name: "Buscar modelo" }),
          "zzzz"
        );
        yield* play
          .expect(HtmlLocator.role("button", { name: "Limpiar búsqueda" }))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Limpiar búsqueda" })
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Ver todos en Collares" })
        );
        yield* play.type(
          HtmlLocator.role("searchbox", { name: "Buscar modelo" }),
          "zzzz"
        );
        yield* play
          .expect(
            Locator.text("No encontramos modelos con esa búsqueda en Collares.")
          )
          .toExist();
        yield* play
          .expect(
            HtmlLocator.role("button", { name: "Buscar en todos los modelos" })
          )
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            emptyCmds
          )
        )
      )
    );

    // Stock zero-search recovery + matching checkbox copy
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.type(
          HtmlLocator.role("searchbox", { name: "Buscar modelo en taller" }),
          "zzzz"
        );
        yield* play
          .expect(
            Locator.text("Probá con otro nombre o activá «Ver sin stock».")
          )
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Limpiar búsqueda" }))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Ver sin stock" })
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Limpiar búsqueda" })
        );
        yield* play.expect(Locator.text("Collar Sol")).toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/stock" }),
            TestHost.layer(),
            TestClock.layer(),
            emptyCmds
          )
        )
      )
    );

    // Vendidas loading state hides empty-state subtext
    const pendingSalesCmds = Layer.mergeAll(
      ClaspCommandsLayer.pipe(
        Layer.provide(
          ClaspClient.testLayer({
            serverNowIso: "2026-12-21T12:00:00.000Z",
          })
        )
      ),
      LoadSalesCommand.toLayer(() => Effect.never)
    );
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("tab", { name: "Vendidas (0)" }));
        yield* play.click(HtmlLocator.role("button", { name: "Directa" }));
        yield* play.expect(Locator.text("Cargando ventas...")).toExist();
        yield* play
          .expect(
            Locator.text(
              "Cuando vendas desde Stock, desde el local o entregues un encargo, va a sumar acá."
            )
          )
          .toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/stock" }),
            TestHost.layer(),
            TestClock.layer(),
            pendingSalesCmds
          )
        )
      )
    );
  });

  it("sanitizes browser transport, JSON, timeout, and unreadable-file errors without leaking English", async () => {
    const origFetch = globalThis.fetch;
    try {
      const outcomes = await Effect.runPromise(
        Effect.forEach(
          [
            [
              async () =>
                await Promise.resolve(
                  Response.json(
                    {
                      _tag: "DbQueryError",
                      message:
                        "UnknownError: Failed to execute batch: Network connection lost.",
                    },
                    { status: 500 }
                  )
                ),
              COPY_ERRORS.serverError,
            ] as const,
            [
              async () =>
                await Promise.resolve(
                  new Response("{truncated", {
                    status: 200,
                    headers: { "content-type": "application/json" },
                  })
                ),
              COPY_ERRORS.serverError,
            ] as const,
            [
              async () =>
                await Promise.resolve(new Response("", { status: 200 })),
              COPY_ERRORS.serverError,
            ] as const,
            [
              async () =>
                await Promise.reject(
                  new TypeError("The network connection was lost.")
                ),
              COPY_ERRORS.connectionFailed,
            ] as const,
            [
              async () => await Promise.reject(new Error("signal timed out")),
              COPY_ERRORS.connectionFailed,
            ] as const,
            [
              async () =>
                await Promise.resolve(
                  Response.json(
                    { message: "Too many requests. Try again later." },
                    { status: 429 }
                  )
                ),
              "Hiciste muchos intentos seguidos. Esperá unos segundos e intentá de nuevo.",
            ] as const,
            [
              async () =>
                await Promise.resolve(
                  Response.json(
                    { message: "Unrecognized English proxy error" },
                    { status: 400 }
                  )
                ),
              COPY_ERRORS.genericActionFailed,
            ] as const,
            [
              async () =>
                await Promise.resolve(
                  Response.json(
                    {
                      _tag: "ValidationError",
                      message: "Completá «Nombre del insumo» antes de guardar.",
                    },
                    { status: 400 }
                  )
                ),
              "Completá «Nombre del insumo» antes de guardar.",
            ] as const,
            [
              async () =>
                await Promise.resolve(
                  Response.json(
                    { error: COPY_ERRORS.csrfRejected },
                    { status: 403 }
                  )
                ),
              COPY_ERRORS.csrfRejected,
            ] as const,
          ],
          ([fn, expected]) =>
            Effect.gen(function* () {
              globalThis.fetch = fn as typeof fetch;
              const client = yield* ClaspClient;
              const err = yield* client.loadWorkspace.pipe(Effect.flip);
              return { actual: err.message, expected };
            }).pipe(Effect.provide(ClaspClient.browserLayer)),
          { concurrency: 1 }
        )
      );
      for (const { actual, expected } of outcomes) {
        expect(actual).toBe(expected);
      }

      const unreadableFile = {
        name: "broken.jpg",
        type: "image/jpeg",
        size: 100,
        arrayBuffer: async () =>
          await Promise.reject(
            new Error("The requested file could not be read.")
          ),
      } as unknown as File;
      const photoErr = await Effect.runPromise(
        Effect.gen(function* () {
          const client = yield* ClaspClient;
          return yield* client
            .preparePhotoFile(unreadableFile)
            .pipe(Effect.flip);
        }).pipe(Effect.provide(ClaspClient.browserLayer))
      );
      expect(photoErr.message).toBe(COPY_ERRORS.photoFallback);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("clears confirmations on failed conflicting mutation, identifies multi-photo target, enforces maxlength=60 and distinct labels, and fixes singular/plural sale copy", async () => {
    const deletedPhotoIds: Array<string> = [];
    const multiPhotoDesign: WorkspaceSnapshot["designs"][number] = {
      design: {
        id: "des-r6",
        name: "Collar Doble",
        sku: "CD-1",
        category: "necklace",
        wholesalePriceMicros: toCostMicros(10_000),
        retailPriceMicros: toCostMicros(20_000),
        finishedStockQty: 2,
        localStockQty: 2,
        notes: "",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        archivedAt: null,
      },
      recipe: [],
      photos: [
        {
          id: "pho-1",
          designId: "des-r6",
          mimeType: "image/jpeg",
          sortOrder: 0,
          url: "/api/design-photos/pho-1",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "pho-2",
          designId: "des-r6",
          mimeType: "image/jpeg",
          sortOrder: 1,
          url: "/api/design-photos/pho-2",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      unitCostMicros: toCostMicros(1000),
      canBuild: 0,
    };
    const readyComm: WorkspaceSnapshot["commissions"][number] = {
      id: "com-r5",
      clientName: "Ana",
      kind: "custom",
      designId: null,
      title: "Aro Luna",
      quantity: 1,
      unitPriceMicros: toCostMicros(10_000),
      totalPriceMicros: toCostMicros(10_000),
      estimatedCostMicros: toCostMicros(2000),
      builtCostMicros: toCostMicros(2000),
      materialsDeducted: true,
      status: "ready",
      saleId: null,
      notes: "",
      createdAt: "2026-12-20T12:00:00.000Z",
      readyAt: "2026-12-20T13:00:00.000Z",
      deliveredAt: null,
      cancelledAt: null,
      materials: [],
    };
    const localOneSale: WorkspaceSnapshot["sales"][number] = {
      id: "sal-loc-1",
      designId: "des-r6",
      designName: "Collar Doble",
      quantitySold: 1,
      channel: "wholesale",
      stockSource: "local",
      commissionId: null,
      clientName: "",
      isCustom: false,
      unitPriceMicros: toCostMicros(10_000),
      totalRevenueMicros: toCostMicros(10_000),
      unitCostMicros: toCostMicros(1000),
      totalCostMicros: toCostMicros(1000),
      notes: "",
      soldAt: "2026-12-20T12:00:00.000Z",
      status: "active",
      voidedAt: null,
    };
    const studioTwoSale: WorkspaceSnapshot["sales"][number] = {
      ...localOneSale,
      id: "sal-stu-2",
      quantitySold: 2,
      channel: "direct",
      stockSource: "studio",
      unitPriceMicros: toCostMicros(20_000),
      totalRevenueMicros: toCostMicros(40_000),
      totalCostMicros: toCostMicros(2000),
    };
    const voidedSale: WorkspaceSnapshot["sales"][number] = {
      ...localOneSale,
      id: "sal-void-1",
      status: "voided",
      voidedAt: "2026-12-20T14:00:00.000Z",
    };

    const stockCmds = Layer.merge(
      ClaspCommandsLayer.pipe(
        Layer.provide(
          ClaspClient.testLayer({
            serverNowIso: "2026-12-21T12:00:00.000Z",
            materials: [
              {
                id: "mat-r8",
                name: "Perla 6 mm",
                category: "pearl",
                supplierName: "Once",
                supplierCode: "P6",
                unit: "pcs",
                stockQtyMillis: toQtyMillis(50),
                lowStockThresholdMillis: toQtyMillis(5),
                currentUnitCostMicros: toCostMicros(100),
                currency: "ARS",
                notes: "",
                photoUrl: null,
                createdAt: "2026-12-01T00:00:00.000Z",
                updatedAt: "2026-12-01T00:00:00.000Z",
                archivedAt: null,
              },
            ],
            designs: [multiPhotoDesign],
            commissions: [readyComm],
            sales: [localOneSale, voidedSale],
            salesMonthlyRollups: [
              {
                monthKey: "2026-12",
                channel: "direct",
                saleCount: 1,
                unitsSold: 2,
                revenueMicros: toCostMicros(40_000),
                costMicros: toCostMicros(2000),
              },
              {
                monthKey: "2026-12",
                channel: "wholesale",
                saleCount: 1,
                unitsSold: 1,
                revenueMicros: toCostMicros(10_000),
                costMicros: toCostMicros(1000),
              },
            ],
          })
        )
      ),
      DeliverCommissionCommand.toLayer(() =>
        Effect.succeed({ ok: false as const, message: COPY_ERRORS.serverError })
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("tab", { name: "Encargos (1)" }));
        yield* play.click(
          HtmlLocator.role("button", { name: "Cancelar encargo" })
        );
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sí, cancelar encargo" }))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Entregar y cobrar" })
        );
        yield* play.expect(Locator.text(COPY_ERRORS.serverError)).toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sí, cancelar encargo" }))
          .toBeAbsent();

        yield* play.click(HtmlLocator.role("tab", { name: "Vendidas (3)" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: "Anular" }))
          .toHaveCount(1);
        yield* play.click(HtmlLocator.role("button", { name: "Anular" }));
        yield* play
          .expect(Locator.text("¿Anulás esta venta? Vuelve 1 pieza al local."))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Mantener venta" })
        );

        yield* play.click(HtmlLocator.role("tab", { name: /^Stock /u }));
        yield* play.click(
          HtmlLocator.role("checkbox", { name: /Ver sin stock/u })
        );
        yield* play.type(
          HtmlLocator.role("searchbox", { name: /Buscar/u }),
          "zzzzzz"
        );
        yield* play
          .expect(Locator.text("Probá con otro nombre o limpiá la búsqueda."))
          .toExist();

        yield* play.click(HtmlLocator.role("tab", { name: "Encargos (1)" }));
        yield* play.click(
          HtmlLocator.role("button", { name: "+ Nuevo encargo" })
        );
        yield* play.click(HtmlLocator.role("button", { name: "A medida" }));
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", { name: "Cantidad de piezas" })
          )
          .toExist();
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" })
          )
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/stock" }),
            TestHost.layer(),
            TestClock.layer(),
            stockCmds
          )
        )
      )
    );

    const pluralStudioCmds = ClaspCommandsLayer.pipe(
      Layer.provide(
        ClaspClient.testLayer({
          serverNowIso: "2026-12-21T12:00:00.000Z",
          designs: [multiPhotoDesign],
          sales: [studioTwoSale],
          salesMonthlyRollups: [
            {
              monthKey: "2026-12",
              channel: "direct",
              saleCount: 1,
              unitsSold: 2,
              revenueMicros: toCostMicros(40_000),
              costMicros: toCostMicros(2000),
            },
          ],
        })
      )
    );
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("tab", { name: "Vendidas (2)" }));
        yield* play.click(HtmlLocator.role("button", { name: "Anular" }));
        yield* play
          .expect(
            Locator.text("¿Anulás esta venta? Vuelven 2 piezas al taller.")
          )
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/stock" }),
            TestHost.layer(),
            TestClock.layer(),
            pluralStudioCmds
          )
        )
      )
    );

    const designCmds = Layer.merge(
      ClaspCommandsLayer.pipe(
        Layer.provide(
          ClaspClient.testLayer({
            designs: [multiPhotoDesign],
          })
        )
      ),
      DeleteDesignPhotoCommand.toLayer(({ photoId }) =>
        Effect.sync(() => {
          deletedPhotoIds.push(photoId);
          return { ok: true as const, message: "Foto eliminada." };
        })
      )
    );
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(
          HtmlLocator.role("button", { name: /Collar Doble/u })
        );
        yield* play.click(
          HtmlLocator.role("button", {
            name: "Eliminar foto 1 de Collar Doble",
          })
        );
        yield* play
          .expect(Locator.text("¿Seguro que querés eliminar la foto 1 de 2?"))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", {
            name: "Eliminar foto 2 de Collar Doble",
          })
        );
        yield* play
          .expect(Locator.text("¿Seguro que querés eliminar la foto 2 de 2?"))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Sí, eliminar foto" })
        );
        expect(deletedPhotoIds).toEqual(["pho-2"]);

        yield* play.click(
          HtmlLocator.role("button", { name: "Editar modelo" })
        );
        yield* play.change(
          HtmlLocator.role("combobox", { name: /Tipo/u }),
          "__custom__"
        );
        yield* play
          .expect(
            HtmlLocator.role("textbox", { name: "Nombre del nuevo tipo" })
          )
          .toHaveAttribute("maxlength", "60");
        yield* play
          .expect(
            HtmlLocator.role("textbox", { name: "Nombre del nuevo tipo" })
          )
          .toHaveAttribute("aria-required", "true");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            designCmds
          )
        )
      )
    );
  });

  it("clears confirmations on duplicate/photo-prep failures and resets, hides voided-sale bar, and enforces required recipe and named commission material inputs", async () => {
    const sampleMat: WorkspaceSnapshot["materials"][number] = {
      id: "mat-r2-1",
      name: "Perla 6 mm",
      category: "pearl",
      supplierName: "Once",
      supplierCode: "P6",
      unit: "pcs",
      stockQtyMillis: toQtyMillis(50),
      lowStockThresholdMillis: toQtyMillis(5),
      currentUnitCostMicros: toCostMicros(100),
      currency: "ARS",
      notes: "",
      photoUrl: null,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      archivedAt: null,
    };
    const sampleDesign: WorkspaceSnapshot["designs"][number] = {
      design: {
        id: "des-r2-1",
        name: "Collar Sol",
        sku: "CS-1",
        category: "necklace",
        wholesalePriceMicros: toCostMicros(10_000),
        retailPriceMicros: toCostMicros(20_000),
        finishedStockQty: 1,
        localStockQty: 0,
        notes: "",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        archivedAt: null,
      },
      recipe: [],
      photos: [
        {
          id: "pho-r2-1",
          designId: "des-r2-1",
          mimeType: "image/jpeg",
          sortOrder: 0,
          url: "/api/design-photos/pho-r2-1",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      unitCostMicros: toCostMicros(1000),
      canBuild: 0,
    };
    const voidedSale: WorkspaceSnapshot["sales"][number] = {
      id: "sal-r2-void",
      designId: "des-r2-1",
      designName: "Collar Sol",
      quantitySold: 1,
      channel: "direct",
      stockSource: "studio",
      commissionId: null,
      clientName: "",
      isCustom: false,
      unitPriceMicros: toCostMicros(20_000),
      totalRevenueMicros: toCostMicros(20_000),
      unitCostMicros: toCostMicros(1000),
      totalCostMicros: toCostMicros(1000),
      notes: "",
      soldAt: "2026-12-20T12:00:00.000Z",
      status: "voided",
      voidedAt: "2026-12-20T14:00:00.000Z",
    };
    const snapshot: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      serverNowIso: "2026-12-21T12:00:00.000Z",
      materials: [sampleMat],
      designs: [sampleDesign],
      sales: [voidedSale],
    };

    // B2 + G3 + N6: Story assertions for photo-prep failure, duplicate failure, route/tab/search/detail resets, and voided-sale guard
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const story = (yield* Story.make(App, {
            route: AppRoute.Designs(),
          })).loaded("workspace", snapshot);

          // Photo-prep failure clears confirmingDeleteDesignPhoto
          story.send(
            AppMessage.RequestedConfirmDeleteDesignPhoto({
              designId: "des-r2-1",
              photoId: "pho-r2-1",
            })
          );
          expect(story.model.confirmingDeleteDesignPhoto).toEqual({
            designId: "des-r2-1",
            photoId: "pho-r2-1",
          });
          story.send(
            AppMessage.CompletedPrepareExistingDesignPhotos({
              designId: "des-r2-1",
              photos: [],
              failedCount: 1,
            })
          );
          expect(story.model.confirmingDeleteDesignPhoto).toBeNull();

          // Duplicate save failure clears confirmingDeleteDesignPhoto
          story.send(
            AppMessage.RequestedConfirmDeleteDesignPhoto({
              designId: "des-r2-1",
              photoId: "pho-r2-1",
            })
          );
          story.send(
            AppMessage.CompletedCreateDesign({
              ok: false,
              design: null,
              message: COPY_ERRORS.serverError,
            })
          );
          expect(story.model.confirmingDeleteDesignPhoto).toBeNull();

          // Detail close resets photo confirmation
          story.send(
            AppMessage.RequestedConfirmDeleteDesignPhoto({
              designId: "des-r2-1",
              photoId: "pho-r2-1",
            })
          );
          story.send(AppMessage.ClosedDesignDetail());
          expect(story.model.confirmingDeleteDesignPhoto).toBeNull();

          // Route, tab, and search resets clear commission confirmation
          story.send(
            AppMessage.RequestedConfirmCancelCommission({
              commissionId: "com-1",
            })
          );
          story.send(AppMessage.UpdatedStockSearch({ value: "collar" }));
          expect(story.model.confirmingCancelCommissionId).toBeNull();

          story.send(
            AppMessage.RequestedConfirmCancelCommission({
              commissionId: "com-1",
            })
          );
          story.send(AppMessage.SelectedStockTabMode({ mode: "sold" }));
          expect(story.model.confirmingCancelCommissionId).toBeNull();

          story.send(
            AppMessage.RequestedConfirmCancelCommission({
              commissionId: "com-1",
            })
          );
          story.send(AppMessage.ChangedRoute({ route: AppRoute.Home() }));
          expect(story.model.confirmingCancelCommissionId).toBeNull();

          // R3-1: custom-type save/failure, draft photo prep failure, and sales filters clear confirmations
          story.send(
            AppMessage.RequestedConfirmDeleteDesignPhoto({
              designId: "des-r2-1",
              photoId: "pho-r2-1",
            })
          );
          story.send(
            AppMessage.CompletedAddDesignType({
              ok: false,
              name: "",
              customDesignTypes: [],
              message: COPY_ERRORS.serverError,
            })
          );
          expect(story.model.confirmingDeleteDesignPhoto).toBeNull();

          story.send(
            AppMessage.RequestedConfirmDeleteDesignPhoto({
              designId: "des-r2-1",
              photoId: "pho-r2-1",
            })
          );
          story.send(
            AppMessage.CompletedPrepareDesignPhotos({
              photos: [],
              failedCount: 1,
            })
          );
          expect(story.model.confirmingDeleteDesignPhoto).toBeNull();

          story.send(
            AppMessage.RequestedConfirmVoidExpense({ expenseId: "exp-1" })
          );
          story.send(
            AppMessage.SelectedSalesChannelFilter({ channel: "direct" })
          );
          expect(story.model.confirmingVoidExpenseId).toBeNull();
          story.resolve(LoadSalesCommand, {
            ok: true as const,
            requestSeq: 1,
            sales: [],
            hasMore: false,
            append: false,
          });

          story.send(
            AppMessage.RequestedConfirmCancelCommission({
              commissionId: "com-1",
            })
          );
          story.send(
            AppMessage.SelectedSalesMonthFilter({ monthKey: "2026-12" })
          );
          expect(story.model.confirmingCancelCommissionId).toBeNull();
          story.resolve(LoadSalesCommand, {
            ok: true as const,
            requestSeq: 2,
            sales: [],
            hasMore: false,
            append: false,
          });
          story.resolve(LoadExpensesCommand, {
            ok: true as const,
            requestSeq: 1,
            expenses: [],
            hasMore: false,
            append: false,
          });

          // G3: CompletedMutation failure clears active confirmation directly
          story.send(
            AppMessage.RequestedConfirmCancelCommission({
              commissionId: "com-1",
            })
          );
          story.send(
            AppMessage.CompletedMutation({
              ok: false,
              message: COPY_ERRORS.serverError,
              resetScope: "commission",
            })
          );
          expect(story.model.confirmingCancelCommissionId).toBeNull();

          // R3-2: direct SubmittedCommission rejects pending material with blank qty
          story.send(AppMessage.OpenedCommissionModal({ kind: "custom" }));
          story.send(
            AppMessage.UpdatedCommissionField({
              field: "clientName",
              value: "Sofi",
            })
          );
          story.send(
            AppMessage.UpdatedCommissionField({
              field: "title",
              value: "Collar único",
            })
          );
          story.send(
            AppMessage.UpdatedCommissionField({
              field: "unitPrice",
              value: "15000",
            })
          );
          story.send(
            AppMessage.SelectedCommissionMaterialOption({
              materialId: sampleMat.id,
            })
          );
          story.send(AppMessage.SubmittedCommission());
          expect(Option.getOrNull(story.model.statusBanner)?.message).toBe(
            "Ingresá una cantidad mayor a 0 para el insumo elegido (o limpialo antes de guardar)."
          );

          // Voided sale never renders confirmation bar even if state holds its ID
          story.send(AppMessage.ChangedRoute({ route: AppRoute.Stock() }));
          story.send(AppMessage.SelectedStockTabMode({ mode: "sold" }));
          story.send(
            AppMessage.RequestedConfirmVoidSale({ saleId: voidedSale.id })
          );
          const staleVoidViewModel: ViewModel = {
            ...story.model,
            workspace: snapshot,
            staleRefreshError: null,
            staleRefreshWaiting: false,
            confirmingVoidSaleId: voidedSale.id,
            stockTabMode: "sold",
          };
          const VoidGuardProbe = Html.component({
            name: "VoidGuardProbe",
            props: Schema.Struct({}),
            model: Schema.Struct({}),
            message: AppMessage,
          }).make({
            init: () => ({}),
            update: ($) => $.model,
            view: (h) => renderStockView(h, staleVoidViewModel),
          });
          const voidRendered = yield* ssr(VoidGuardProbe, {});
          expect(voidRendered.html).not.toContain("Sí, anular venta");
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              Router.memory({ routes: AppRoute, url: "/designs" }),
              TestHost.layer(),
              TestClock.layer(),
              ClaspCommandsLayer.pipe(
                Layer.provide(ClaspClient.testLayer(snapshot))
              )
            )
          )
        )
      )
    );

    // B2 UI repro: open photo confirm -> Duplicar -> failed Guardar copia clears Sí, eliminar foto
    const dupFailCmds = Layer.merge(
      ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer(snapshot))),
      CreateDesignCommand.toLayer(() =>
        Effect.succeed({
          ok: false as const,
          design: null,
          message: COPY_ERRORS.serverError,
        })
      )
    );
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("button", { name: /Collar Sol/u }));
        yield* play.click(
          HtmlLocator.role("button", {
            name: "Eliminar foto 1 de Collar Sol",
          })
        );
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sí, eliminar foto" }))
          .toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Duplicar" }));
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar copia" })
        );
        yield* play.expect(Locator.text(COPY_ERRORS.serverError)).toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Sí, eliminar foto" }))
          .toBeAbsent();

        // B4: recipe editor marks pending & added quantities as aria-required="true"
        yield* play.click(
          HtmlLocator.role("combobox", { name: "Insumo para agregar" })
        );
        yield* play.click(HtmlLocator.role("option", { name: /Perla 6 mm/u }));
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" })
          )
          .toHaveAttribute("aria-required", "true");
        yield* play.type(
          HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" }),
          "3"
        );
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", { name: "Cantidad de Perla 6 mm" })
          )
          .toHaveAttribute("aria-required", "true");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/designs" }),
            TestHost.layer(),
            TestClock.layer(),
            dupFailCmds
          )
        )
      )
    );

    // B4: custom commission modal names & marks added material quantity input
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.click(HtmlLocator.role("tab", { name: "Encargos (0)" }));
        yield* play.click(HtmlLocator.role("button", { name: "+ Encargo" }));
        yield* play.click(HtmlLocator.role("button", { name: "A medida" }));
        yield* play.click(HtmlLocator.role("textbox", { name: "Insumo" }));
        yield* play.type(
          HtmlLocator.role("textbox", { name: "Insumo" }),
          "Perla"
        );
        yield* play.click(HtmlLocator.role("button", { name: /Perla 6 mm/u }));
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" })
          )
          .toHaveAttribute("aria-required", "true");
        yield* play.type(
          HtmlLocator.role("textbox", { name: "Clienta" }),
          "Sofi"
        );
        yield* play.type(
          HtmlLocator.role("textbox", { name: "Descripción de la pieza" }),
          "Collar único"
        );
        yield* play.type(
          HtmlLocator.role("spinbutton", { name: "Precio unitario ($)" }),
          "15000"
        );
        yield* play
          .expect(
            Locator.text(
              "Completá cantidad del insumo elegido para guardar el encargo."
            )
          )
          .toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar encargo" }))
          .toBeDisabled();
        yield* play.type(
          HtmlLocator.role("spinbutton", { name: "Cantidad de insumo" }),
          "2"
        );
        yield* play.click(HtmlLocator.role("button", { name: "+ Sumar" }));
        yield* play
          .expect(
            HtmlLocator.role("spinbutton", { name: "Cantidad de Perla 6 mm" })
          )
          .toHaveAttribute("aria-required", "true");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/stock" }),
            TestHost.layer(),
            TestClock.layer(),
            ClaspCommandsLayer.pipe(
              Layer.provide(ClaspClient.testLayer(snapshot))
            )
          )
        )
      )
    );
  });

  it("normalizes material photo data URLs without double-prefixing, matches testLayer contract, and isolates overlapping selections", async () => {
    const TINY_PNG_B64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const TINY_WEBP_B64 =
      "UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
    const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_B64}`;
    const TINY_WEBP_DATA_URL = `data:image/webp;base64,${TINY_WEBP_B64}`;

    expect(normalizePhotoDataUrl("image/jpeg", TINY_PNG_DATA_URL)).toBe(
      TINY_PNG_DATA_URL
    );
    expect(
      normalizePhotoDataUrl(
        "image/png",
        `  DATA:IMAGE/PNG;BASE64,${TINY_PNG_B64}  `
      )
    ).toBe(`DATA:IMAGE/PNG;BASE64,${TINY_PNG_B64}`);
    expect(
      normalizePhotoDataUrl("image/png", "data:application/pdf;base64,AQID")
    ).toBe("data:application/pdf;base64,AQID");
    expect(
      normalizePhotoDataUrl("image/png; charset=utf-8", TINY_PNG_B64)
    ).toBe(TINY_PNG_DATA_URL);

    const pngBytes = decodeBase64Bytes(TINY_PNG_B64);
    const webpBytes = decodeBase64Bytes(TINY_WEBP_B64);

    // Direct testLayer contract check (Opus F2 / Astra N1)
    const testLayerResults = await Effect.runPromise(
      Effect.gen(function* () {
        const client = yield* ClaspClient;
        const paramPng = yield* client.preparePhotoFile(
          new File([pngBytes], "param.png", {
            type: "image/png; charset=utf-8",
          })
        );
        const untyped = yield* client.preparePhotoFile(
          new File([pngBytes], "sin-tipo.bin", { type: "" })
        );
        return { paramPng, untyped };
      }).pipe(Effect.provide(ClaspClient.testLayer()))
    );
    expect(testLayerResults.paramPng).toEqual({
      fileName: "param.png",
      mimeType: "image/png",
      dataUrl: "data:image/png;base64,dGVzdA==",
    });
    expect(testLayerResults.untyped).toEqual({
      fileName: "sin-tipo.bin",
      mimeType: "image/jpeg",
      dataUrl: "data:image/jpeg;base64,dGVzdA==",
    });

    const otherMaterial = {
      ...pearl,
      id: "mat-chain",
      name: "Cadena dorada",
      supplierName: "Once Cadenas",
      photoUrl: "/api/material-photos/mph-chain-1",
    };
    const snapshot: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      materials: [pearl, otherMaterial],
      suppliers: ["Once Perlas", "Once Cadenas"],
    };

    // Story checks: closed form, closed editor, switched editor, and rapid re-pick
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Materials() }).loaded(
          "workspace",
          snapshot
        );
        story.send(AppMessage.ToggledNewMaterialForm());
        story.send(
          AppMessage.PickedNewMaterialPhoto({
            file: new File([pngBytes], "uno.png", { type: "image/png" }),
          })
        );
        const firstNewReq = story.model.materialForm.activePhotoRequestId ?? 0;
        story.keepPending(PreparePhotoFileCommand);
        story.send(
          AppMessage.PickedNewMaterialPhoto({
            file: new File([webpBytes], "dos.webp", { type: "image/webp" }),
          })
        );
        const secondNewReq = story.model.materialForm.activePhotoRequestId ?? 0;
        expect(secondNewReq).toBeGreaterThan(firstNewReq);
        story.keepPending(PreparePhotoFileCommand);
        story.send(
          AppMessage.CompletedPrepareNewMaterialPhoto({
            ok: true,
            requestId: secondNewReq,
            fileName: "dos.webp",
            mimeType: "image/webp",
            dataUrl: TINY_WEBP_DATA_URL,
            error: Option.none(),
          })
        );
        story.send(
          AppMessage.CompletedPrepareNewMaterialPhoto({
            ok: true,
            requestId: firstNewReq,
            fileName: "uno.png",
            mimeType: "image/png",
            dataUrl: TINY_PNG_DATA_URL,
            error: Option.none(),
          })
        );
        expect(story.model.materialForm.photo?.fileName).toBe("dos.webp");
        expect(story.model.materialForm.photo?.dataUrl).toBe(
          TINY_WEBP_DATA_URL
        );

        story.send(AppMessage.ToggledNewMaterialForm());
        story.send(
          AppMessage.CompletedPrepareNewMaterialPhoto({
            ok: true,
            requestId: secondNewReq,
            fileName: "tarde.png",
            mimeType: "image/png",
            dataUrl: TINY_PNG_DATA_URL,
            error: Option.none(),
          })
        );
        expect(story.model.materialForm.open).toBeFalsy();
        expect(story.model.materialForm.photo).toBeNull();

        story.send(AppMessage.OpenedMaterialEditor({ materialId: pearl.id }));
        story.send(
          AppMessage.PickedEditMaterialPhoto({
            file: new File([webpBytes], "vieja.webp", { type: "image/webp" }),
          })
        );
        const editReq = story.model.materialEditForm.activePhotoRequestId ?? 0;
        story.keepPending(PreparePhotoFileCommand);
        story.send(AppMessage.ClosedMaterialEditor());
        story.send(
          AppMessage.CompletedPrepareEditMaterialPhoto({
            ok: true,
            requestId: editReq,
            materialId: pearl.id,
            fileName: "vieja.webp",
            mimeType: "image/webp",
            dataUrl: TINY_WEBP_DATA_URL,
            error: Option.none(),
          })
        );
        expect(story.model.materialEditForm.materialId).toBeNull();
        expect(story.model.materialEditForm.newPhoto).toBeNull();

        story.send(AppMessage.OpenedMaterialEditor({ materialId: pearl.id }));
        story.send(
          AppMessage.OpenedMaterialEditor({ materialId: otherMaterial.id })
        );
        story.send(
          AppMessage.CompletedPrepareEditMaterialPhoto({
            ok: false,
            requestId: editReq,
            materialId: pearl.id,
            fileName: "",
            mimeType: "",
            dataUrl: "",
            error: Option.some("Error viejo"),
          })
        );
        expect(story.model.materialEditForm.materialId).toBe(otherMaterial.id);
        expect(story.model.materialEditForm.newPhoto).toBeNull();
        expect(Option.isNone(story.model.statusBanner)).toBeTruthy();
      }).pipe(
        Effect.provide(Router.memory({ routes: AppRoute, url: "/materials" }))
      )
    );

    // Normal browserLayer flow across new, edit, and duplicate-override
    const createdPayloads: Array<{
      readonly name: string;
      readonly photo?: {
        readonly mimeType: string;
        readonly dataBase64: string;
      } | null;
      readonly copyPhotoFromMaterialId?: string | null;
    }> = [];
    const updatedPayloads: Array<{
      readonly materialId: string;
      readonly photoMode: "keep" | "remove" | "replace";
      readonly photo?: {
        readonly mimeType: string;
        readonly dataBase64: string;
      } | null;
    }> = [];

    const makeCmds = () =>
      Layer.mergeAll(
        ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer(snapshot))),
        Layer.fresh(
          PreparePhotoFileCommand.layer.pipe(
            Layer.provide(ClaspClient.browserLayer)
          )
        ),
        CreateMaterialCommand.toLayer((payload) =>
          Effect.sync(() => {
            createdPayloads.push({
              name: payload.name,
              photo: payload.photo,
              copyPhotoFromMaterialId: payload.copyPhotoFromMaterialId,
            });
            return { ok: true as const, message: "Insumo guardado." };
          })
        ),
        UpdateMaterialCommand.toLayer((payload) =>
          Effect.sync(() => {
            updatedPayloads.push({
              materialId: payload.materialId,
              photoMode: payload.photoMode,
              photo: payload.photo,
            });
            return { ok: true as const, message: "Cambios guardados." };
          })
        )
      );

    const pngFile = new File([pngBytes], "perla.png", { type: "image/png" });
    const webpFile = new File([webpBytes], "cierre.webp", {
      type: "image/webp",
    });
    const dupFile = new File([pngBytes], "copia.png", { type: "image/png" });

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        // 1. New material photo via real ClaspClient.browserLayer
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play.type(
          HtmlLocator.role("textbox", { name: "¿Qué es?" }),
          "Perla nueva"
        );
        yield* play.change(
          HtmlLocator.role("combobox", { name: "¿Dónde lo comprás?" }),
          "Once Perlas"
        );
        yield* play.drop(
          HtmlLocator.role("button", { name: "Sacar o elegir foto" }),
          { files: [pngFile] }
        );
        yield* play
          .expect(HtmlLocator.role("img", { name: "Perla nueva" }))
          .toHaveAttribute("src", TINY_PNG_DATA_URL);
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar insumo" })
        );

        // 2. Edit existing material photo via real ClaspClient.browserLayer
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla de río 6 mm/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Editar" }));
        yield* play.drop(HtmlLocator.role("button", { name: "Cambiar foto" }), {
          files: [webpFile],
        });
        yield* play
          .expect(HtmlLocator.role("img", { name: "Perla de río 6 mm" }))
          .toHaveAttribute("src", TINY_WEBP_DATA_URL);
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar cambios" })
        );

        // 3. Duplicate material with existing photo and replace it before saving
        yield* play.click(HtmlLocator.role("button", { name: "Duplicar" }));
        yield* play.drop(HtmlLocator.role("button", { name: "Cambiar foto" }), {
          files: [dupFile],
        });
        yield* play
          .expect(
            HtmlLocator.role("img", { name: "Perla de río 6 mm (copia)" })
          )
          .toHaveAttribute("src", TINY_PNG_DATA_URL);
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar copia" })
        );
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            makeCmds()
          )
        )
      )
    );

    expect(createdPayloads).toEqual([
      {
        name: "Perla nueva",
        photo: {
          mimeType: "image/png",
          dataBase64: TINY_PNG_DATA_URL,
        },
        copyPhotoFromMaterialId: null,
      },
      {
        name: "Perla de río 6 mm (copia)",
        photo: {
          mimeType: "image/png",
          dataBase64: TINY_PNG_DATA_URL,
        },
        copyPhotoFromMaterialId: null,
      },
    ]);
    expect(updatedPayloads).toEqual([
      {
        materialId: pearl.id,
        photoMode: "replace",
        photo: {
          mimeType: "image/webp",
          dataBase64: TINY_WEBP_DATA_URL,
        },
      },
    ]);

    // Delayed-read HtmlPlay race tests (Opus F1 / Astra R1 & R2)
    createdPayloads.length = 0;
    updatedPayloads.length = 0;

    const dupRaceFile = makeDelayedFile(
      "perla-lenta.png",
      "image/png",
      pngBytes
    );
    const reopenNewRaceFile = makeDelayedFile(
      "cancelada.png",
      "image/png",
      pngBytes
    );
    const editCancelRaceFile = makeDelayedFile(
      "edit-cancelada.png",
      "image/png",
      pngBytes
    );
    const editOldErrFile = makeDelayedFile(
      "edit-error-viejo.png",
      "image/png",
      pngBytes
    );
    const editFreshFile = makeDelayedFile(
      "edit-nueva.webp",
      "image/webp",
      webpBytes
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        // Race 1: Duplicate A -> pick delayed photo -> duplicate B -> resolve A -> save B
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla de río 6 mm/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Duplicar" }));
        yield* play.drop(HtmlLocator.role("button", { name: "Cambiar foto" }), {
          files: [dupRaceFile.file],
        });
        yield* play.click(
          HtmlLocator.role("button", { name: /Cadena dorada/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Duplicar" }));
        dupRaceFile.resolve();
        yield* Effect.promise(async () => {
          await delay(10);
        });
        yield* play
          .expect(HtmlLocator.role("img", { name: "Cadena dorada (copia)" }))
          .toHaveAttribute("src", "/api/material-photos/mph-chain-1");
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar copia" })
        );

        // Race 2: New material -> pick delayed photo -> Cancelar -> reopen + Agregar -> resolve old -> save
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play.drop(
          HtmlLocator.role("button", { name: "Sacar o elegir foto" }),
          { files: [reopenNewRaceFile.file] }
        );
        yield* play.click(HtmlLocator.role("button", { name: "Cancelar" }));
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        reopenNewRaceFile.resolve();
        yield* Effect.promise(async () => {
          await delay(10);
        });
        yield* play.type(
          HtmlLocator.role("textbox", { name: "¿Qué es?" }),
          "Sin foto vieja"
        );
        yield* play.change(
          HtmlLocator.role("combobox", { name: "¿Dónde lo comprás?" }),
          "Once Perlas"
        );
        yield* play
          .expect(HtmlLocator.role("img", { name: "Sin foto vieja" }))
          .toBeAbsent();
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar insumo" })
        );

        // Race 3: Edit A -> pick delayed photo -> Cancelar -> reopen Edit A -> resolve old -> save
        yield* play.click(
          HtmlLocator.role("button", { name: /Perla de río 6 mm/u })
        );
        yield* play.click(HtmlLocator.role("button", { name: "Editar" }));
        yield* play.drop(HtmlLocator.role("button", { name: "Cambiar foto" }), {
          files: [editCancelRaceFile.file],
        });
        yield* play.click(HtmlLocator.role("button", { name: "Cancelar" }));
        yield* play.click(HtmlLocator.role("button", { name: "Editar" }));
        editCancelRaceFile.resolve();
        yield* Effect.promise(async () => {
          await delay(10);
        });
        yield* play
          .expect(HtmlLocator.role("img", { name: "Perla de río 6 mm" }))
          .toHaveAttribute("src", "/api/material-photos/mph-pearl-1");
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar cambios" })
        );

        // Race 4: Edit A -> pick delayed photo 1 (rejects) -> Cancelar -> reopen Edit A -> pick photo 2 -> reject 1 -> resolve 2 -> save
        yield* play.click(HtmlLocator.role("button", { name: "Editar" }));
        yield* play.drop(HtmlLocator.role("button", { name: "Cambiar foto" }), {
          files: [editOldErrFile.file],
        });
        yield* play.click(HtmlLocator.role("button", { name: "Cancelar" }));
        yield* play.click(HtmlLocator.role("button", { name: "Editar" }));
        yield* play.drop(HtmlLocator.role("button", { name: "Cambiar foto" }), {
          files: [editFreshFile.file],
        });
        editOldErrFile.reject(new Error("old read failed"));
        yield* Effect.promise(async () => {
          await delay(10);
        });
        yield* play
          .expect(Locator.text(COPY_ERRORS.photoFallback))
          .toBeAbsent();
        expect(play.root.model()?.materialEditForm.preparingPhoto).toBeTruthy();
        expect(
          play.root.model()?.materialEditForm.activePhotoRequestId
        ).toBeGreaterThan(0);
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar cambios" }))
          .toHaveAttribute("aria-disabled", "true");
        editFreshFile.resolve();
        yield* Effect.promise(async () => {
          await delay(10);
        });
        yield* play
          .expect(HtmlLocator.role("img", { name: "Perla de río 6 mm" }))
          .toHaveAttribute("src", TINY_WEBP_DATA_URL);
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar cambios" })
        );
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            makeCmds()
          )
        )
      )
    );

    expect(createdPayloads).toEqual([
      {
        name: "Cadena dorada (copia)",
        photo: null,
        copyPhotoFromMaterialId: otherMaterial.id,
      },
      {
        name: "Sin foto vieja",
        photo: null,
        copyPhotoFromMaterialId: null,
      },
    ]);
    expect(updatedPayloads).toEqual([
      {
        materialId: pearl.id,
        photoMode: "keep",
        photo: null,
      },
      {
        materialId: pearl.id,
        photoMode: "replace",
        photo: {
          mimeType: "image/webp",
          dataBase64: TINY_WEBP_DATA_URL,
        },
      },
    ]);
  });

  it("ignores stale photo success and failure after reopening with a fresh pick or removing a photo", async () => {
    const TINY_PNG_B64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const TINY_WEBP_B64 =
      "UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
    const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_B64}`;
    const TINY_WEBP_DATA_URL = `data:image/webp;base64,${TINY_WEBP_B64}`;
    const pngBytes = decodeBase64Bytes(TINY_PNG_B64);
    const webpBytes = decodeBase64Bytes(TINY_WEBP_B64);

    const snapshot: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      materials: [pearl],
      suppliers: ["Once Perlas"],
    };

    // 1. Story: removal invalidates pending photo request on both new and edit forms
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Materials() }).loaded(
          "workspace",
          snapshot
        );
        story.send(AppMessage.ToggledNewMaterialForm());
        story.send(
          AppMessage.PickedNewMaterialPhoto({
            file: new File([pngBytes], "nuevo.png", { type: "image/png" }),
          })
        );
        const newReqId = story.model.materialForm.activePhotoRequestId ?? 0;
        expect(newReqId).toBeGreaterThan(0);
        story.keepPending(PreparePhotoFileCommand);
        story.send(AppMessage.RemovedNewMaterialPhoto());
        expect(story.model.materialForm.preparingPhoto).toBeFalsy();
        expect(story.model.materialForm.activePhotoRequestId).toBeNull();
        story.send(
          AppMessage.CompletedPrepareNewMaterialPhoto({
            ok: true,
            requestId: newReqId,
            fileName: "nuevo.png",
            mimeType: "image/png",
            dataUrl: TINY_PNG_DATA_URL,
            error: Option.none(),
          })
        );
        story.send(
          AppMessage.CompletedPrepareNewMaterialPhoto({
            ok: false,
            requestId: newReqId,
            fileName: "",
            mimeType: "",
            dataUrl: "",
            error: Option.some("Error viejo"),
          })
        );
        expect(story.model.materialForm.photo).toBeNull();
        expect(Option.isNone(story.model.statusBanner)).toBeTruthy();

        story.send(AppMessage.OpenedMaterialEditor({ materialId: pearl.id }));
        story.send(
          AppMessage.PickedEditMaterialPhoto({
            file: new File([pngBytes], "edit.png", { type: "image/png" }),
          })
        );
        const editReqId =
          story.model.materialEditForm.activePhotoRequestId ?? 0;
        expect(editReqId).toBeGreaterThan(0);
        story.keepPending(PreparePhotoFileCommand);
        story.send(AppMessage.RemovedEditMaterialPhoto());
        expect(story.model.materialEditForm.preparingPhoto).toBeFalsy();
        expect(story.model.materialEditForm.activePhotoRequestId).toBeNull();
        expect(story.model.materialEditForm.removeExistingPhoto).toBeTruthy();
        story.send(
          AppMessage.CompletedPrepareEditMaterialPhoto({
            ok: true,
            requestId: editReqId,
            materialId: pearl.id,
            fileName: "edit.png",
            mimeType: "image/png",
            dataUrl: TINY_PNG_DATA_URL,
            error: Option.none(),
          })
        );
        story.send(
          AppMessage.CompletedPrepareEditMaterialPhoto({
            ok: false,
            requestId: editReqId,
            materialId: pearl.id,
            fileName: "",
            mimeType: "",
            dataUrl: "",
            error: Option.some("Error viejo"),
          })
        );
        expect(story.model.materialEditForm.newPhoto).toBeNull();
        expect(story.model.materialEditForm.removeExistingPhoto).toBeTruthy();
        expect(Option.isNone(story.model.statusBanner)).toBeTruthy();
      }).pipe(
        Effect.provide(Router.memory({ routes: AppRoute, url: "/materials" }))
      )
    );

    // 2. HtmlPlay: reopened new-material form with fresh pick ignores stale success and stale failure
    const createdPayloads: Array<{
      readonly name: string;
      readonly photo?: {
        readonly mimeType: string;
        readonly dataBase64: string;
      } | null;
      readonly copyPhotoFromMaterialId?: string | null;
    }> = [];
    const cmds = Layer.mergeAll(
      ClaspCommandsLayer.pipe(Layer.provide(ClaspClient.testLayer(snapshot))),
      Layer.fresh(
        PreparePhotoFileCommand.layer.pipe(
          Layer.provide(ClaspClient.browserLayer)
        )
      ),
      CreateMaterialCommand.toLayer((payload) =>
        Effect.sync(() => {
          createdPayloads.push({
            name: payload.name,
            photo: payload.photo,
            copyPhotoFromMaterialId: payload.copyPhotoFromMaterialId,
          });
          return { ok: true as const, message: "Insumo guardado." };
        })
      )
    );

    const reopenFreshOldPng = makeDelayedFile(
      "vieja.png",
      "image/png",
      pngBytes
    );
    const reopenFreshNewWebp = makeDelayedFile(
      "fresca.webp",
      "image/webp",
      webpBytes
    );
    const reopenErrOldPng = makeDelayedFile(
      "error-viejo.png",
      "image/png",
      pngBytes
    );
    const reopenErrNewWebp = makeDelayedFile(
      "valida.webp",
      "image/webp",
      webpBytes
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        // Stale success during fresh pick after reopening new-material form
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play.drop(
          HtmlLocator.role("button", { name: "Sacar o elegir foto" }),
          { files: [reopenFreshOldPng.file] }
        );
        yield* play.click(HtmlLocator.role("button", { name: "Cancelar" }));
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play.drop(
          HtmlLocator.role("button", { name: "Sacar o elegir foto" }),
          { files: [reopenFreshNewWebp.file] }
        );
        reopenFreshOldPng.resolve();
        yield* Effect.promise(async () => {
          await delay(10);
        });
        expect(play.root.model()?.materialForm.preparingPhoto).toBeTruthy();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar insumo" }))
          .toHaveAttribute("aria-disabled", "true");
        reopenFreshNewWebp.resolve();
        yield* Effect.promise(async () => {
          await delay(10);
        });
        yield* play.type(
          HtmlLocator.role("textbox", { name: "¿Qué es?" }),
          "Con foto fresca"
        );
        yield* play.change(
          HtmlLocator.role("combobox", { name: "¿Dónde lo comprás?" }),
          "Once Perlas"
        );
        yield* play
          .expect(HtmlLocator.role("img", { name: "Con foto fresca" }))
          .toHaveAttribute("src", TINY_WEBP_DATA_URL);
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar insumo" })
        );

        // Stale failure during fresh pick after reopening new-material form
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play.drop(
          HtmlLocator.role("button", { name: "Sacar o elegir foto" }),
          { files: [reopenErrOldPng.file] }
        );
        yield* play.click(HtmlLocator.role("button", { name: "Cancelar" }));
        yield* play.click(HtmlLocator.role("button", { name: "+ Agregar" }));
        yield* play.drop(
          HtmlLocator.role("button", { name: "Sacar o elegir foto" }),
          { files: [reopenErrNewWebp.file] }
        );
        reopenErrOldPng.reject(new Error("stale new-form read failed"));
        yield* Effect.promise(async () => {
          await delay(10);
        });
        yield* play
          .expect(Locator.text(COPY_ERRORS.photoFallback))
          .toBeAbsent();
        expect(play.root.model()?.materialForm.preparingPhoto).toBeTruthy();
        yield* play
          .expect(HtmlLocator.role("button", { name: "Guardar insumo" }))
          .toHaveAttribute("aria-disabled", "true");
        reopenErrNewWebp.resolve();
        yield* Effect.promise(async () => {
          await delay(10);
        });
        yield* play.type(
          HtmlLocator.role("textbox", { name: "¿Qué es?" }),
          "Con foto válida"
        );
        yield* play.change(
          HtmlLocator.role("combobox", { name: "¿Dónde lo comprás?" }),
          "Once Perlas"
        );
        yield* play
          .expect(HtmlLocator.role("img", { name: "Con foto válida" }))
          .toHaveAttribute("src", TINY_WEBP_DATA_URL);
        yield* play.click(
          HtmlLocator.role("button", { name: "Guardar insumo" })
        );
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/materials" }),
            TestHost.layer(),
            TestClock.layer(),
            cmds
          )
        )
      )
    );

    expect(createdPayloads).toEqual([
      {
        name: "Con foto fresca",
        photo: {
          mimeType: "image/webp",
          dataBase64: TINY_WEBP_DATA_URL,
        },
        copyPhotoFromMaterialId: null,
      },
      {
        name: "Con foto válida",
        photo: {
          mimeType: "image/webp",
          dataBase64: TINY_WEBP_DATA_URL,
        },
        copyPhotoFromMaterialId: null,
      },
    ]);
  });
});
