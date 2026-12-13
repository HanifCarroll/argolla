// @vitest-environment happy-dom
import { Router } from "@effect/ui";
import { HtmlLocator, HtmlPlay, ssr } from "@effect/ui/html/testing";
import { Story, TestHost } from "@effect/ui/testing";
import { Effect, Layer } from "effect";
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
} from "../../src/services/ClaspClient.ts";

const pearl = {
  id: "mat-pearl",
  name: "6mm Freshwater Pearl",
  category: "pearl" as const,
  supplierName: "Once Beads",
  supplierCode: "PRL-06",
  unit: "pcs" as const,
  stockQtyMillis: toQtyMillis(84),
  lowStockThresholdMillis: toQtyMillis(20),
  currentUnitCostMicros: toCostMicros(0.14),
  currency: "USD",
  notes: "",
  createdAt: "2026-12-13T00:00:00.000Z",
  updatedAt: "2026-12-13T00:00:00.000Z",
  archivedAt: null,
};

const sampleForecast = {
  designId: "des-1",
  designName: "Perla Classic Necklace",
  sku: "NCK-PRL-01",
  category: "necklace" as const,
  recipeLineCount: 1,
  canBuild: 2,
  unitCostMicros: toCostMicros(5.88),
  retailPriceMicros: toCostMicros(38),
  grossMarginPct: 84.5,
  bottleneckMaterialNames: ["6mm Freshwater Pearl"],
  lines: [],
};

const makeTestCommands = () =>
  ClaspCommandsLayer.pipe(
    Layer.provide(
      ClaspClient.testLayer({
        materials: [pearl],
        forecasts: [sampleForecast],
        designs: [
          {
            design: {
              id: "des-1",
              name: "Perla Classic Necklace",
              sku: "NCK-PRL-01",
              category: "necklace",
              retailPriceMicros: toCostMicros(38),
              notes: "",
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
            unitCostMicros: toCostMicros(5.88),
            canBuild: 2,
          },
        ],
      })
    )
  );

describe("Clasp UI and PWA runtime", () => {
  it("tracks theme, drawer, batch planner, and route transitions in Story", async () => {
    await Effect.runPromise(
      Effect.sync(() => {
        const story = Story.start(App, { route: AppRoute.Home() });
        expect(story.model.darkMode).toBeFalsy();
        story.send(AppMessage.ToggledTheme({ darkMode: true }));
        expect(story.model.darkMode).toBeTruthy();
        story.send(AppMessage.SetDrawerOpen({ open: true }));
        expect(story.model.drawerOpen).toBeTruthy();
        story.send(AppMessage.ToggledBatchPlanner());
        expect(story.model.batchPlanOpen).toBeTruthy();
        story.send(AppMessage.ChangedRoute({ route: AppRoute.Vision() }));
        expect(story.model.route._tag).toBe("Vision");
        expect(story.model.drawerOpen).toBeFalsy();
      }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: "/" })))
    );
  });

  it("renders Forecast, Materials, Designs, Vision Lab, and Login via HtmlPlay and SSR", async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play
          .expect(HtmlLocator.role("heading", { name: "Build Forecast" }))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Batch Planner" })
        );
        yield* play
          .expect(
            HtmlLocator.role("heading", {
              name: "Market & Restock Batch Planner",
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

    const routesToCheck = [
      {
        url: "/",
        serverText: "Build Forecast",
        hydratedText: "Perla Classic Necklace",
      },
      {
        url: "/materials",
        serverText: "Materials",
        hydratedText: "PRL-06",
      },
      {
        url: "/designs",
        serverText: "Designs &amp; Recipes",
        hydratedText: "Perla Classic Necklace",
      },
      {
        url: "/vision",
        serverText: "AI Vision Lab",
        hydratedText: "Run Photo Check",
      },
      {
        url: "/login",
        serverText: "Continue with Google",
        hydratedText: "Continue with Google",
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
          hydratedText: check.hydratedText,
        };
      })
    );
    for (const item of ssrChecks) {
      expect(item.rendered.html).toContain(item.serverText);
      expect(item.rendered.adopted.length).toBeGreaterThan(0);
    }
  });

  it("injects #app-config safely and keeps strict camera-safe CSP", () => {
    const html =
      '<!doctype html><html><head><title>Clasp</title></head><body><div id="app"></div></body></html>';
    const injected = injectRuntimeIntoHtml(html, {
      siteOrigin: "https://clasp.hanifcarroll.com",
    });
    expect(injected).toContain('id="app-config"');
    expect(injected).toContain("clasp.hanifcarroll.com");
    expect(EFFECT_UI_CSP).toContain("script-src 'self'");
    expect(EFFECT_UI_CSP).toContain("img-src 'self' data: blob: https:");
    expect(EFFECT_UI_CSP).toContain("frame-ancestors 'none'");
  });
});
