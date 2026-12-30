import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { D1Database } from "@cloudflare/workers-types";
import { Deferred, Effect, Layer, Option } from "effect";
import { HttpRouter } from "effect/http";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runSyntheticSeed } from "../../scripts/seed-demo.ts";
import { COPY_ERRORS } from "../../src/copy/esAr.ts";
import { toCostMicros, toQtyMillis } from "../../src/domain/types.ts";
import { makeServerRouterLayer } from "../../src/server/router.ts";
import { AppConfig } from "../../src/services/AppConfig.ts";
import { Auth } from "../../src/services/Auth.ts";
import { ClaspClient } from "../../src/services/ClaspClient.ts";
import { ClaspClientServerLayer } from "../../src/services/ClaspServer.ts";
import { Db } from "../../src/services/Db.ts";
import { normalizePhotoDataUrl } from "../../src/ui/model.ts";

const ORIGIN = "https://warehouse.hanifcarroll.com";

const decodeBase64Bytes = (b64: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(b64);
  const buffer = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.codePointAt(i) ?? 0;
  }
  return bytes;
};

const runMigrations = async (db: D1Database): Promise<void> => {
  const dir = path.resolve(process.cwd(), "migrations");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .toSorted();
  const allStatements = files.flatMap((file) => {
    const rawSql = readFileSync(path.resolve(dir, file), "utf-8");
    return rawSql
      .split(";")
      .map((stmt) => stmt.replaceAll(/\s+/gu, " ").trim())
      .filter((stmt) => stmt.length > 0)
      .map((stmt) => `${stmt};`);
  });
  await db.exec(allStatements.join("\n"));
};

const verifyLateMaterialsAndPaginatedSales = async (
  d1: D1Database,
  handler: { readonly handler: (req: Request) => Promise<Response> },
  designId: string
): Promise<void> => {
  // Material outside alphabetical top-200 still yields exact non-zero cost on sale snapshot
  const bulkStmts = [];
  for (let i = 0; i < 205; i += 1) {
    const idx = String(i).padStart(3, "0");
    bulkStmts.push(
      d1
        .prepare(
          `INSERT INTO materials (id, name, category, supplier_name, supplier_code, unit, stock_qty_millis, low_stock_threshold_millis, current_unit_cost_micros, currency, notes, created_at, updated_at, archived_at)
               VALUES (?, ?, 'bead', 'Bulk Store', '', 'pcs', 10000, 1000, 10000, 'ARS', '', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', NULL)`
        )
        .bind(`mat-aaa-${idx}`, `AAA Filler ${idx}`)
    );
  }
  await d1.batch(bulkStmts);
  const zMatRes = await handler.handler(
    new Request(`${ORIGIN}/api/materials`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        name: "ZZZ Late Alphabet Clasp",
        category: "clasp",
        supplierName: "Libertad",
        unit: "pcs",
        stockQtyMillis: toQtyMillis(10),
        lowStockThresholdMillis: toQtyMillis(2),
        currentUnitCostMicros: toCostMicros(500),
      }),
    })
  );
  const zMat = (await zMatRes.json()) as { readonly id: string };
  const zDesignRes = await handler.handler(
    new Request(`${ORIGIN}/api/designs`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        name: "ZZZ Necklace",
        category: "necklace",
        retailPriceMicros: toCostMicros(2000),
        recipe: [{ materialId: zMat.id, qtyPerUnitMillis: toQtyMillis(2) }],
      }),
    })
  );
  const zDesign = (await zDesignRes.json()) as {
    readonly design: { readonly id: string };
  };
  await handler.handler(
    new Request(`${ORIGIN}/api/designs/${zDesign.design.id}/finished-stock`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ deltaQty: 1 }),
    })
  );
  const zSaleRes = await handler.handler(
    new Request(`${ORIGIN}/api/sales`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        designId: zDesign.design.id,
        quantitySold: 1,
        channel: "direct",
        unitPriceMicros: toCostMicros(2000),
      }),
    })
  );
  expect(zSaleRes.status).toBe(201);
  const zSale = (await zSaleRes.json()) as {
    readonly unitCostMicros: number;
  };
  expect(zSale.unitCostMicros).toBe(toCostMicros(1000));

  // Workspace designs and forecasts must ALSO reflect the exact cost and canBuild past 200 materials
  const wsLateMatRes = await handler.handler(
    new Request(`${ORIGIN}/api/workspace`)
  );
  const wsLateMat = (await wsLateMatRes.json()) as {
    readonly designs: ReadonlyArray<{
      readonly design: { readonly id: string };
      readonly unitCostMicros: number;
      readonly canBuild: number;
    }>;
    readonly forecasts: ReadonlyArray<{
      readonly designId: string;
      readonly unitCostMicros: number;
      readonly canBuild: number;
    }>;
  };
  const wsZDesign = wsLateMat.designs.find(
    (d) => d.design.id === zDesign.design.id
  );
  expect(wsZDesign?.unitCostMicros).toBe(toCostMicros(1000));
  expect(wsZDesign?.canBuild).toBe(5);
  const wsZForecast = wsLateMat.forecasts.find(
    (f) => f.designId === zDesign.design.id
  );
  expect(wsZForecast?.unitCostMicros).toBe(toCostMicros(1000));
  expect(wsZForecast?.canBuild).toBe(5);

  // Filtered + keyset-paginated GET /api/sales retrieves older months regardless of page size
  await d1.batch([
    d1
      .prepare(
        `INSERT INTO design_sales (id, design_id, design_name, quantity_sold, channel, unit_price_micros, total_revenue_micros, unit_cost_micros, total_cost_micros, status, notes, sold_at, voided_at)
             VALUES ('sal-oct-1', ?, 'Perla Strand', 1, 'direct', 240000000, 240000000, 80000000, 80000000, 'active', 'Oct 1', '2026-10-15T15:00:00.000Z', NULL)`
      )
      .bind(designId),
    d1
      .prepare(
        `INSERT INTO design_sales (id, design_id, design_name, quantity_sold, channel, unit_price_micros, total_revenue_micros, unit_cost_micros, total_cost_micros, status, notes, sold_at, voided_at)
             VALUES ('sal-oct-2', ?, 'Perla Strand', 2, 'direct', 240000000, 480000000, 80000000, 160000000, 'active', 'Oct 2', '2026-10-16T15:00:00.000Z', NULL)`
      )
      .bind(designId),
  ]);
  const octPage1Res = await handler.handler(
    new Request(`${ORIGIN}/api/sales?month=2026-10&channel=direct&limit=1`)
  );
  expect(octPage1Res.status).toBe(200);
  const octPage1 = (await octPage1Res.json()) as {
    readonly sales: ReadonlyArray<{
      readonly id: string;
      readonly soldAt: string;
    }>;
    readonly hasMore: boolean;
  };
  expect(octPage1.sales.map((s) => s.id)).toEqual(["sal-oct-2"]);
  expect(octPage1.hasMore).toBeTruthy();

  const [cursorRow] = octPage1.sales;
  const octPage2Res = await handler.handler(
    new Request(
      `${ORIGIN}/api/sales?month=2026-10&channel=direct&limit=1&cursorSoldAt=${encodeURIComponent(cursorRow?.soldAt ?? "")}&cursorId=${encodeURIComponent(cursorRow?.id ?? "")}`
    )
  );
  const octPage2 = (await octPage2Res.json()) as {
    readonly sales: ReadonlyArray<{ readonly id: string }>;
    readonly hasMore: boolean;
  };
  expect(octPage2.sales.map((s) => s.id)).toEqual(["sal-oct-1"]);
  expect(octPage2.hasMore).toBeFalsy();

  await d1.batch([
    d1.prepare(
      "DELETE FROM design_sales WHERE id IN ('sal-oct-1', 'sal-oct-2')"
    ),
    d1.prepare("DELETE FROM materials WHERE id LIKE 'mat-aaa-%'"),
  ]);
};

describe("Clasp D1 persistence and end-to-end HTTP workflows via Miniflare", () => {
  let mf: Miniflare;
  let d1: D1Database;

  beforeAll(async () => {
    mf = new Miniflare({
      workers: [
        {
          config: {
            name: "warehouse-d1-test",
            compatibilityDate: "2026-08-25",
            manifest: {
              mainModule: "index.js",
              modules: {
                "index.js": {
                  type: "esm",
                  contents:
                    'export default { fetch: () => new Response("ok") };',
                },
              },
            },
            env: {
              DB: { type: "d1", id: "warehouse-test-db" },
            },
          },
        },
      ],
    });
    d1 = (await mf.getD1Database("DB")) as unknown as D1Database;
    await runMigrations(d1);
  });

  afterAll(async () => {
    await mf.dispose();
  });

  it("handles materials, purchases, recipes, builds, finished stock, sales, and idempotent voids", async () => {
    const layer = makeServerRouterLayer({
      document: (rendered) =>
        `<!doctype html><html><head>${rendered.head}</head><body><div id="app">${rendered.html}</div></body></html>`,
    }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(AppConfig.testLayer(), Db.fromD1(d1), Auth.testLayer())
      )
    );

    const handler = HttpRouter.toWebHandler(layer, { disableLogger: true });
    await handler.ready();
    try {
      const healthRes = await handler.handler(
        new Request(`${ORIGIN}/api/health`)
      );
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toMatchObject({ ok: true, dbOk: true });

      const pearlRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "6mm Freshwater Pearl",
            category: "pearl",
            supplierName: "Once Beads",
            supplierCode: "PRL-06",
            unit: "pcs",
            stockQtyMillis: toQtyMillis(50),
            lowStockThresholdMillis: toQtyMillis(20),
            currentUnitCostMicros: toCostMicros(0.1),
          }),
        })
      );
      expect(pearlRes.status).toBe(201);
      const pearl = (await pearlRes.json()) as { readonly id: string };

      const claspRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Gold Clasp",
            category: "clasp",
            supplierName: "Libertad",
            supplierCode: "CLP-10",
            unit: "pcs",
            stockQtyMillis: toQtyMillis(2),
            lowStockThresholdMillis: toQtyMillis(5),
            currentUnitCostMicros: toCostMicros(0.5),
          }),
        })
      );
      expect(claspRes.status).toBe(201);
      const clasp = (await claspRes.json()) as { readonly id: string };

      const searchByCode = await handler.handler(
        new Request(`${ORIGIN}/api/materials?q=PRL-06`)
      );
      expect(searchByCode.status).toBe(200);
      const searchBody = (await searchByCode.json()) as {
        readonly materials: ReadonlyArray<{ readonly id: string }>;
      };
      expect(searchBody.materials.map((m) => m.id)).toEqual([pearl.id]);

      const purchaseRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${pearl.id}/purchases`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            quantityMillis: toQtyMillis(50),
            totalCostMicros: toCostMicros(7.5),
            notes: "Restock price increase",
          }),
        })
      );
      expect(purchaseRes.status).toBe(201);

      const historyRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${pearl.id}/history`)
      );
      expect(historyRes.status).toBe(200);
      const history = (await historyRes.json()) as {
        readonly material: {
          readonly stockQtyMillis: number;
          readonly currentUnitCostMicros: number;
        };
        readonly priceHistory: ReadonlyArray<{
          readonly previousUnitCostMicros: number;
          readonly newUnitCostMicros: number;
        }>;
      };
      expect(history.material.stockQtyMillis).toBe(toQtyMillis(100));
      expect(history.material.currentUnitCostMicros).toBe(toCostMicros(0.15));
      expect(history.priceHistory).toHaveLength(1);
      expect(history.priceHistory[0]?.previousUnitCostMicros).toBe(
        toCostMicros(0.1)
      );
      expect(history.priceHistory[0]?.newUnitCostMicros).toBe(
        toCostMicros(0.15)
      );

      const badAdjust = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${clasp.id}/adjustments`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            deltaQtyMillis: toQtyMillis(-5),
            notes: "Too negative",
          }),
        })
      );
      expect(badAdjust.status).toBe(400);

      const designRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Perla Strand",
            category: "necklace",
            retailPriceMicros: toCostMicros(30),
          }),
        })
      );
      expect(designRes.status).toBe(201);
      const designWrap = (await designRes.json()) as {
        readonly design: { readonly id: string };
      };

      const recipeRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs/${designWrap.design.id}/recipe`, {
          method: "PUT",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            lines: [
              { materialId: pearl.id, qtyPerUnitMillis: toQtyMillis(40) },
              { materialId: clasp.id, qtyPerUnitMillis: toQtyMillis(1) },
            ],
          }),
        })
      );
      expect(recipeRes.status).toBe(200);
      const recipeUpdated = (await recipeRes.json()) as {
        readonly canBuild: number;
        readonly unitCostMicros: number;
      };
      expect(recipeUpdated.canBuild).toBe(2);
      expect(recipeUpdated.unitCostMicros).toBe(toCostMicros(40 * 0.15 + 0.5));

      const planRes = await handler.handler(
        new Request(`${ORIGIN}/api/forecast/plan`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            targets: [{ designId: designWrap.design.id, desiredQty: 4 }],
          }),
        })
      );
      expect(planRes.status).toBe(200);
      const plan = (await planRes.json()) as {
        readonly canFulfillAll: boolean;
        readonly shortfalls: ReadonlyArray<{ readonly materialId: string }>;
      };
      expect(plan.canFulfillAll).toBeFalsy();
      expect(plan.shortfalls).toHaveLength(2);

      const tooManyRes = await handler.handler(
        new Request(`${ORIGIN}/api/builds`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            designId: designWrap.design.id,
            quantityBuilt: 3,
          }),
        })
      );
      expect(tooManyRes.status).toBe(409);

      const buildRes = await handler.handler(
        new Request(`${ORIGIN}/api/builds`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            designId: designWrap.design.id,
            quantityBuilt: 2,
          }),
        })
      );
      expect(buildRes.status).toBe(201);
      const build = (await buildRes.json()) as {
        readonly id: string;
        readonly status: string;
      };
      expect(build.status).toBe("active");

      const afterBuildHist = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${pearl.id}/history`)
      );
      const afterBuildBody = (await afterBuildHist.json()) as {
        readonly material: { readonly stockQtyMillis: number };
      };
      expect(afterBuildBody.material.stockQtyMillis).toBe(toQtyMillis(20));

      const voidRes = await handler.handler(
        new Request(`${ORIGIN}/api/builds/${build.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidRes.status).toBe(200);

      const voidTwiceRes = await handler.handler(
        new Request(`${ORIGIN}/api/builds/${build.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidTwiceRes.status).toBe(409);

      const restoredHist = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${pearl.id}/history`)
      );
      const restoredBody = (await restoredHist.json()) as {
        readonly material: { readonly stockQtyMillis: number };
      };
      expect(restoredBody.material.stockQtyMillis).toBe(toQtyMillis(100));

      // Foto IA endpoints are removed and return 404
      const removedVisionRes = await handler.handler(
        new Request(`${ORIGIN}/api/vision/benchmarks`)
      );
      expect(removedVisionRes.status).toBe(404);

      // Build increments finished stock automatically
      const buildForStockRes = await handler.handler(
        new Request(`${ORIGIN}/api/builds`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            designId: designWrap.design.id,
            quantityBuilt: 2,
            notes: "Stock inicial por armado",
          }),
        })
      );
      expect(buildForStockRes.status).toBe(201);

      const page = await handler.handler(new Request(`${ORIGIN}/api/builds`));
      const { builds } = (await page.json()) as {
        builds: Array<{ id: string; builtAt: string }>;
      };
      const [first] = builds;
      if (!first) throw new Error("Expected build");
      const older = await handler.handler(
        new Request(
          `${ORIGIN}/api/builds?${new URLSearchParams({ cursorBuiltAt: first.builtAt, cursorId: first.id })}`
        )
      );
      expect(builds.length).toBeGreaterThan(1);
      expect(await older.json()).toEqual({ builds: builds.slice(1) });
      // Manual adjustment adds 3 more finished pieces without changing raw materials
      const adjStockRes = await handler.handler(
        new Request(
          `${ORIGIN}/api/designs/${designWrap.design.id}/finished-stock`,
          {
            method: "POST",
            headers: { "content-type": "application/json", origin: ORIGIN },
            body: JSON.stringify({
              deltaQty: 3,
              notes: "Piezas ya armadas",
            }),
          }
        )
      );
      expect(adjStockRes.status).toBe(200);
      const adjStockBody = (await adjStockRes.json()) as {
        readonly design: {
          readonly design: { readonly finishedStockQty: number };
        };
        readonly adjustment: { readonly balanceAfter: number };
      };
      expect(adjStockBody.design.design.finishedStockQty).toBe(5);
      expect(adjStockBody.adjustment.balanceAfter).toBe(5);

      // Reject adjusting finished stock below zero
      const negStockRes = await handler.handler(
        new Request(
          `${ORIGIN}/api/designs/${designWrap.design.id}/finished-stock`,
          {
            method: "POST",
            headers: { "content-type": "application/json", origin: ORIGIN },
            body: JSON.stringify({ deltaQty: -10 }),
          }
        )
      );
      expect(negStockRes.status).toBe(409);

      // Record a direct sale of 2 units
      const saleRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            designId: designWrap.design.id,
            quantitySold: 2,
            channel: "direct",
            unitPriceMicros: toCostMicros(24_000),
            notes: "Feria Palermo",
          }),
        })
      );
      expect(saleRes.status).toBe(201);
      const saleBody = (await saleRes.json()) as {
        readonly id: string;
        readonly quantitySold: number;
        readonly totalRevenueMicros: number;
        readonly status: string;
      };
      expect(saleBody.quantitySold).toBe(2);
      expect(saleBody.totalRevenueMicros).toBe(toCostMicros(48_000));
      expect(saleBody.status).toBe("active");

      // Reject overselling remaining 3 units
      const oversellRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            designId: designWrap.design.id,
            quantitySold: 4,
            channel: "wholesale",
            unitPriceMicros: toCostMicros(16_000),
          }),
        })
      );
      expect(oversellRes.status).toBe(409);

      // List sales and verify workspace includes them
      const listSalesRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales`)
      );
      expect(listSalesRes.status).toBe(200);
      const listedSales = (await listSalesRes.json()) as {
        readonly sales: ReadonlyArray<{ readonly id: string }>;
      };
      expect(listedSales.sales.map((s) => s.id)).toContain(saleBody.id);

      // Void sale restores finished stock and is idempotent (second void -> 409)
      const voidSaleRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales/${saleBody.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidSaleRes.status).toBe(200);
      const voidSaleTwiceRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales/${saleBody.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidSaleTwiceRes.status).toBe(409);
      const voidSaleTwiceBody = (await voidSaleTwiceRes.json()) as {
        readonly message?: string;
      };
      expect(voidSaleTwiceBody.message).toContain("anulada");

      // Legacy pre-migration build (finished_stock_added = 0): voiding does NOT subtract from finished stock
      await d1
        .prepare(
          `INSERT INTO builds (id, design_id, design_name, quantity_built, finished_stock_added, total_cost_micros, status, notes, built_at, voided_at)
           VALUES ('bld-legacy-1', ?, 'Perla Strand', 3, 0, 1000, 'active', 'legacy', '2026-12-01T10:00:00.000Z', NULL)`
        )
        .bind(designWrap.design.id)
        .run();
      const voidLegacyRes = await handler.handler(
        new Request(`${ORIGIN}/api/builds/bld-legacy-1/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidLegacyRes.status).toBe(200);

      // Sell all 5 in stock -> voiding the post-migration build fails with 409 instead of clamping to 0
      const sellAllRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            designId: designWrap.design.id,
            quantitySold: 5,
            channel: "wholesale",
            unitPriceMicros: toCostMicros(16_000),
            notes: "Vaciar stock",
          }),
        })
      );
      expect(sellAllRes.status).toBe(201);
      const soldAllBody = (await sellAllRes.json()) as { readonly id: string };
      const buildForStockBody = (await buildForStockRes.json()) as {
        readonly id: string;
      };
      const voidSoldBuildRes = await handler.handler(
        new Request(`${ORIGIN}/api/builds/${buildForStockBody.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidSoldBuildRes.status).toBe(409);

      // Restore the 5 sold units so the subsequent checks keep stock = 5
      const undoSellAllRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales/${soldAllBody.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(undoSellAllRes.status).toBe(200);

      // Argentina UTC-3 SQL rollup check: 2027-01-01T01:30:00.000Z is Dec 31 22:30 ART -> month_key '2026-12'
      await d1
        .prepare(
          `INSERT INTO design_sales (id, design_id, design_name, quantity_sold, channel, unit_price_micros, total_revenue_micros, unit_cost_micros, total_cost_micros, status, notes, sold_at, voided_at)
           VALUES ('sal-nye-art', ?, 'Perla Strand', 1, 'direct', 240000000, 240000000, 80000000, 80000000, 'active', 'NYE ART', '2027-01-01T01:30:00.000Z', NULL)`
        )
        .bind(designWrap.design.id)
        .run();
      const wsRollupRes = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      const wsRollup = (await wsRollupRes.json()) as {
        readonly serverNowIso: string;
        readonly salesMonthlyRollups: ReadonlyArray<{
          readonly monthKey: string;
          readonly unitsSold: number;
        }>;
        readonly salesDesignTotals: ReadonlyArray<{
          readonly designId: string;
          readonly soldQty: number;
        }>;
      };
      expect(wsRollup.serverNowIso.length).toBeGreaterThan(10);
      expect(
        wsRollup.salesMonthlyRollups.some(
          (r) => r.monthKey === "2026-12" && r.unitsSold >= 1
        )
      ).toBeTruthy();
      expect(
        wsRollup.salesMonthlyRollups.some((r) => r.monthKey === "2027-01")
      ).toBeFalsy();
      expect(
        wsRollup.salesDesignTotals.find(
          (d) => d.designId === designWrap.design.id
        )?.soldQty
      ).toBe(1);
      await d1
        .prepare("DELETE FROM design_sales WHERE id = 'sal-nye-art'")
        .run();

      // Archived design rejects builds and sales with 404
      const archDesignRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Archivable Ring",
            category: "ring",
            retailPriceMicros: toCostMicros(10_000),
            recipe: [
              { materialId: pearl.id, qtyPerUnitMillis: toQtyMillis(1) },
            ],
          }),
        })
      );
      const archDesign = (await archDesignRes.json()) as {
        readonly design: { readonly id: string };
      };
      await handler.handler(
        new Request(`${ORIGIN}/api/designs/${archDesign.design.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ archived: true }),
        })
      );
      const archBuildRes = await handler.handler(
        new Request(`${ORIGIN}/api/builds`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            designId: archDesign.design.id,
            quantityBuilt: 1,
          }),
        })
      );
      expect(archBuildRes.status).toBe(404);
      const archSaleRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            designId: archDesign.design.id,
            quantitySold: 1,
            channel: "direct",
            unitPriceMicros: toCostMicros(10_000),
          }),
        })
      );
      expect(archSaleRes.status).toBe(404);

      await verifyLateMaterialsAndPaginatedSales(
        d1,
        handler,
        designWrap.design.id
      );

      // Confirm finished stock returned to 5 after voiding sale
      const wsAfterVoidRes = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      const wsAfterVoid = (await wsAfterVoidRes.json()) as {
        readonly designs: ReadonlyArray<{
          readonly design: {
            readonly id: string;
            readonly finishedStockQty: number;
          };
        }>;
      };
      const updatedDesign = wsAfterVoid.designs.find(
        (d) => d.design.id === designWrap.design.id
      );
      expect(updatedDesign?.design.finishedStockQty).toBe(5);

      // Verify index usage on design_sales query plan
      const planRows = await d1
        .prepare(
          "EXPLAIN QUERY PLAN SELECT id FROM design_sales ORDER BY sold_at DESC, id DESC LIMIT 200"
        )
        .all<{ readonly detail: string }>();
      expect(
        planRows.results.some((r) =>
          r.detail.includes("idx_design_sales_sold_at")
        )
      ).toBeTruthy();

      const customTypeRes = await handler.handler(
        new Request(`${ORIGIN}/api/design-types`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ name: "  Choker  " }),
        })
      );
      expect(customTypeRes.status).toBe(201);
      const customTypeBody = (await customTypeRes.json()) as {
        readonly name: string;
        readonly customDesignTypes: ReadonlyArray<string>;
      };
      expect(customTypeBody.name).toBe("Choker");
      expect(customTypeBody.customDesignTypes).toContain("Choker");

      const dedupeTypeRes = await handler.handler(
        new Request(`${ORIGIN}/api/design-types`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ name: "choker" }),
        })
      );
      expect(dedupeTypeRes.status).toBe(201);
      const dedupeBody = (await dedupeTypeRes.json()) as {
        readonly name: string;
        readonly customDesignTypes: ReadonlyArray<string>;
      };
      expect(dedupeBody.name).toBe("Choker");
      expect(dedupeBody.customDesignTypes).toEqual(["Choker"]);

      const builtInAliasRes = await handler.handler(
        new Request(`${ORIGIN}/api/design-types`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ name: "Collar" }),
        })
      );
      expect(builtInAliasRes.status).toBe(201);
      const builtInAliasBody = (await builtInAliasRes.json()) as {
        readonly name: string;
        readonly customDesignTypes: ReadonlyArray<string>;
      };
      expect(builtInAliasBody.name).toBe("necklace");
      expect(builtInAliasBody.customDesignTypes).toEqual(["Choker"]);

      const photoDesignRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Choker Plata",
            category: "Choker",
            retailPriceMicros: toCostMicros(19_000),
            photos: [
              {
                mimeType: "image/png",
                dataBase64: "data:image/png;base64,Zm9vdG8x",
              },
              { mimeType: "image/jpeg", dataBase64: "Zm9vdG8y" },
            ],
          }),
        })
      );
      expect(photoDesignRes.status).toBe(201);
      const photoDesignBody = (await photoDesignRes.json()) as {
        readonly design: { readonly id: string; readonly category: string };
        readonly photos: ReadonlyArray<{
          readonly id: string;
          readonly url: string;
          readonly mimeType: string;
        }>;
      };
      expect(photoDesignBody.design.category).toBe("Choker");
      expect(photoDesignBody.photos).toHaveLength(2);
      const [firstPhoto, secondPhoto] = photoDesignBody.photos;
      if (!firstPhoto || !secondPhoto) {
        throw new Error("Expected two photos on created design");
      }

      const photoFetchRes = await handler.handler(
        new Request(`${ORIGIN}${firstPhoto.url}`)
      );
      expect(photoFetchRes.status).toBe(200);
      expect(photoFetchRes.headers.get("content-type")).toBe("image/png");
      const fetchedText = new TextDecoder().decode(
        await photoFetchRes.arrayBuffer()
      );
      expect(fetchedText).toBe("footo1");

      const workspaceRes = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      expect(workspaceRes.status).toBe(200);
      const workspaceBody = (await workspaceRes.json()) as {
        readonly customDesignTypes: ReadonlyArray<string>;
        readonly forecasts: ReadonlyArray<{
          readonly designId: string;
          readonly coverPhotoUrl: string | null;
        }>;
      };
      expect(workspaceBody.customDesignTypes).toContain("Choker");
      const createdForecast = workspaceBody.forecasts.find(
        (f) => f.designId === photoDesignBody.design.id
      );
      expect(createdForecast?.coverPhotoUrl).toBe(firstPhoto.url);

      const addMorePhotosRes = await handler.handler(
        new Request(
          `${ORIGIN}/api/designs/${photoDesignBody.design.id}/photos`,
          {
            method: "POST",
            headers: { "content-type": "application/json", origin: ORIGIN },
            body: JSON.stringify({
              photos: [{ mimeType: "image/webp", dataBase64: "Zm9vdG8z" }],
            }),
          }
        )
      );
      expect(addMorePhotosRes.status).toBe(201);
      const addMoreBody = (await addMorePhotosRes.json()) as {
        readonly photos: ReadonlyArray<{ readonly id: string }>;
      };
      expect(addMoreBody.photos).toHaveLength(3);

      const tooManyPhotosRes = await handler.handler(
        new Request(
          `${ORIGIN}/api/designs/${photoDesignBody.design.id}/photos`,
          {
            method: "POST",
            headers: { "content-type": "application/json", origin: ORIGIN },
            body: JSON.stringify({
              photos: Array.from({ length: 6 }, () => ({
                mimeType: "image/jpeg",
                dataBase64: "dGVzdA==",
              })),
            }),
          }
        )
      );
      expect(tooManyPhotosRes.status).toBe(400);

      const delPhotoRes = await handler.handler(
        new Request(
          `${ORIGIN}/api/designs/${photoDesignBody.design.id}/photos/${secondPhoto.id}`,
          {
            method: "DELETE",
            headers: { origin: ORIGIN },
          }
        )
      );
      expect(delPhotoRes.status).toBe(200);
      const delPhotoBody = (await delPhotoRes.json()) as {
        readonly photos: ReadonlyArray<{ readonly id: string }>;
      };
      expect(delPhotoBody.photos).toHaveLength(2);

      const deletedFetchRes = await handler.handler(
        new Request(`${ORIGIN}${secondPhoto.url}`)
      );
      expect(deletedFetchRes.status).toBe(404);

      const pricedDesignRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Collar Brisa",
            sku: "COL-BRS-01",
            category: "Collar largo",
            wholesalePriceMicros: toCostMicros(22_000),
            retailPriceMicros: toCostMicros(35_000),
            notes:
              "Terminación dorada con extensión de 5 cm.\nLargo regulable.",
            recipe: [
              { materialId: pearl.id, qtyPerUnitMillis: toQtyMillis(10) },
            ],
          }),
        })
      );
      expect(pricedDesignRes.status).toBe(201);
      const pricedDesignBody = (await pricedDesignRes.json()) as {
        readonly design: {
          readonly id: string;
          readonly wholesalePriceMicros: number | null;
          readonly retailPriceMicros: number | null;
          readonly notes: string;
        };
      };
      expect(pricedDesignBody.design.wholesalePriceMicros).toBe(
        toCostMicros(22_000)
      );
      expect(pricedDesignBody.design.retailPriceMicros).toBe(
        toCostMicros(35_000)
      );
      expect(pricedDesignBody.design.notes).toBe(
        "Terminación dorada con extensión de 5 cm.\nLargo regulable."
      );

      const patchDesignRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs/${pricedDesignBody.design.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            wholesalePriceMicros: toCostMicros(24_500),
            retailPriceMicros: null,
            notes: "Actualizado con cierre reforzado.",
          }),
        })
      );
      expect(patchDesignRes.status).toBe(200);
      const patchedDesignBody = (await patchDesignRes.json()) as {
        readonly design: {
          readonly wholesalePriceMicros: number | null;
          readonly retailPriceMicros: number | null;
          readonly notes: string;
        };
      };
      expect(patchedDesignBody.design.wholesalePriceMicros).toBe(
        toCostMicros(24_500)
      );
      expect(patchedDesignBody.design.retailPriceMicros).toBeNull();
      expect(patchedDesignBody.design.notes).toBe(
        "Actualizado con cierre reforzado."
      );

      const negativeWholesaleRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs/${pricedDesignBody.design.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            wholesalePriceMicros: -500,
          }),
        })
      );
      expect(negativeWholesaleRes.status).toBe(400);

      const strandPearlRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Perla de río 8 mm",
            category: "pearl",
            supplierName: "Once Perlas",
            supplierCode: "PRL-08-TR",
            unit: "strand",
            stockQtyMillis: toQtyMillis(3),
            lowStockThresholdMillis: toQtyMillis(1),
            currentUnitCostMicros: toCostMicros(4500),
            notes: "Tira de 45 perlas aprox.",
            photo: {
              mimeType: "image/png",
              dataBase64: "data:image/png;base64,bWF0cGhvdG8x",
            },
          }),
        })
      );
      expect(strandPearlRes.status).toBe(201);
      const strandPearl = (await strandPearlRes.json()) as {
        readonly id: string;
        readonly unit: string;
        readonly notes: string;
        readonly photoUrl: string | null;
      };
      expect(strandPearl.unit).toBe("strand");
      expect(strandPearl.notes).toBe("Tira de 45 perlas aprox.");
      expect(strandPearl.photoUrl).toMatch(/^\/api\/material-photos\/mph-/u);

      const matPhotoFetchRes = await handler.handler(
        new Request(`${ORIGIN}${strandPearl.photoUrl}`)
      );
      expect(matPhotoFetchRes.status).toBe(200);
      expect(matPhotoFetchRes.headers.get("content-type")).toBe("image/png");
      expect(
        new TextDecoder().decode(await matPhotoFetchRes.arrayBuffer())
      ).toBe("matphoto1");

      const duplicatedRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Perla de río 8 mm (rosa)",
            category: "pearl",
            supplierName: "Once Perlas",
            supplierCode: "PRL-08-RS",
            unit: "strand",
            stockQtyMillis: toQtyMillis(2),
            lowStockThresholdMillis: toQtyMillis(1),
            currentUnitCostMicros: toCostMicros(4500),
            notes: "Tira de 45 perlas aprox.",
            copyPhotoFromMaterialId: strandPearl.id,
          }),
        })
      );
      expect(duplicatedRes.status).toBe(201);
      const duplicatedMat = (await duplicatedRes.json()) as {
        readonly id: string;
        readonly photoUrl: string | null;
      };
      expect(duplicatedMat.photoUrl).toMatch(/^\/api\/material-photos\/mph-/u);
      expect(duplicatedMat.photoUrl).not.toBe(strandPearl.photoUrl);

      const copiedPhotoFetchRes = await handler.handler(
        new Request(`${ORIGIN}${duplicatedMat.photoUrl}`)
      );
      expect(copiedPhotoFetchRes.status).toBe(200);
      expect(
        new TextDecoder().decode(await copiedPhotoFetchRes.arrayBuffer())
      ).toBe("matphoto1");

      const editMatRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${strandPearl.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Perla de río 8 mm (suelta)",
            unit: "pcs",
            currentUnitCostMicros: toCostMicros(120),
            notes: "Ahora se carga por unidad.",
            photo: {
              mimeType: "image/webp",
              dataBase64: "bWF0cGhvdG8y",
            },
          }),
        })
      );
      expect(editMatRes.status).toBe(200);
      const editedMat = (await editMatRes.json()) as {
        readonly name: string;
        readonly unit: string;
        readonly notes: string;
        readonly photoUrl: string | null;
      };
      expect(editedMat.name).toBe("Perla de río 8 mm (suelta)");
      expect(editedMat.unit).toBe("pcs");
      expect(editedMat.notes).toBe("Ahora se carga por unidad.");
      expect(editedMat.photoUrl).not.toBe(strandPearl.photoUrl);

      const removePhotoRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${strandPearl.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ photo: null }),
        })
      );
      expect(removePhotoRes.status).toBe(200);
      const removedPhotoMat = (await removePhotoRes.json()) as {
        readonly photoUrl: string | null;
      };
      expect(removedPhotoMat.photoUrl).toBeNull();

      const removedFetchRes = await handler.handler(
        new Request(`${ORIGIN}${editedMat.photoUrl}`)
      );
      expect(removedFetchRes.status).toBe(404);

      const addSupplierRes = await handler.handler(
        new Request(`${ORIGIN}/api/suppliers`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ name: "Taller Central Bijou" }),
        })
      );
      expect(addSupplierRes.status).toBe(201);
      const addSupplierBody = (await addSupplierRes.json()) as {
        readonly name: string;
        readonly suppliers: ReadonlyArray<string>;
      };
      expect(addSupplierBody.name).toBe("Taller Central Bijou");
      expect(addSupplierBody.suppliers).toContain("Taller Central Bijou");

      const blockedDeleteRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${pearl.id}`, {
          method: "DELETE",
          headers: { origin: ORIGIN },
        })
      );
      expect(blockedDeleteRes.status).toBe(400);

      const deleteUnusedRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${duplicatedMat.id}`, {
          method: "DELETE",
          headers: { origin: ORIGIN },
        })
      );
      expect(deleteUnusedRes.status).toBe(200);
      const deleteUnusedBody = (await deleteUnusedRes.json()) as {
        readonly deletedId: string;
      };
      expect(deleteUnusedBody.deletedId).toBe(duplicatedMat.id);

      const deletedPhotoFetch = await handler.handler(
        new Request(`${ORIGIN}${duplicatedMat.photoUrl}`)
      );
      expect(deletedPhotoFetch.status).toBe(404);

      const duplicatedDesignRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Choker Perla (copia)",
            sku: "CHK-01-B",
            category: "Choker",
            wholesalePriceMicros: toCostMicros(16_000),
            retailPriceMicros: toCostMicros(24_000),
            notes: "Variante plateada",
            recipe: [
              {
                materialId: pearl.id,
                qtyPerUnitMillis: toQtyMillis(10),
                notes: "Perlas frente",
              },
            ],
            copyPhotoIds: [firstPhoto.id],
            photos: [
              {
                mimeType: "image/png",
                dataBase64: btoa("dupfoto"),
              },
            ],
          }),
        })
      );
      expect(duplicatedDesignRes.status).toBe(201);
      const duplicatedDesignBody = (await duplicatedDesignRes.json()) as {
        readonly design: { readonly id: string; readonly name: string };
        readonly recipe: ReadonlyArray<{
          readonly materialId: string;
          readonly qtyPerUnitMillis: number;
          readonly notes: string;
        }>;
        readonly photos: ReadonlyArray<{
          readonly id: string;
          readonly url: string;
          readonly sortOrder: number;
        }>;
        readonly unitCostMicros: number;
      };
      expect(duplicatedDesignBody.design.id).not.toBe(
        photoDesignBody.design.id
      );
      expect(duplicatedDesignBody.design.name).toBe("Choker Perla (copia)");
      expect(duplicatedDesignBody.recipe).toHaveLength(1);
      expect(duplicatedDesignBody.recipe[0]?.materialId).toBe(pearl.id);
      expect(duplicatedDesignBody.recipe[0]?.qtyPerUnitMillis).toBe(
        toQtyMillis(10)
      );
      expect(duplicatedDesignBody.unitCostMicros).toBeGreaterThan(0);
      expect(duplicatedDesignBody.photos).toHaveLength(2);
      const [copiedDesignPhoto, addedDesignPhoto] = duplicatedDesignBody.photos;
      expect(copiedDesignPhoto?.id).not.toBe(firstPhoto.id);
      expect(copiedDesignPhoto?.sortOrder).toBe(0);
      expect(addedDesignPhoto?.sortOrder).toBe(1);

      const copiedPhotoFetch = await handler.handler(
        new Request(`${ORIGIN}${copiedDesignPhoto?.url ?? ""}`)
      );
      expect(copiedPhotoFetch.status).toBe(200);
      expect(
        new TextDecoder().decode(await copiedPhotoFetch.arrayBuffer())
      ).toBe("footo1");

      const addedPhotoFetch = await handler.handler(
        new Request(`${ORIGIN}${addedDesignPhoto?.url ?? ""}`)
      );
      expect(addedPhotoFetch.status).toBe(200);
      expect(
        new TextDecoder().decode(await addedPhotoFetch.arrayBuffer())
      ).toBe("dupfoto");

      const tooManyPhotosDupRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Choker Demasiadas Fotos",
            category: "Choker",
            retailPriceMicros: null,
            copyPhotoIds: [firstPhoto.id],
            photos: Array.from({ length: 8 }, (_, idx) => ({
              mimeType: "image/png",
              dataBase64: btoa(`extra-${idx}`),
            })),
          }),
        })
      );
      expect(tooManyPhotosDupRes.status).toBe(400);

      const seedResult = await Effect.runPromise(runSyntheticSeed(d1));
      expect(seedResult.seeded).toBeFalsy();
    } finally {
      await handler.dispose();
    }
  });

  it("handles local consignment transfers, direct catalog & custom commissions, extra expenses, and profit rollups", async () => {
    const layer = makeServerRouterLayer({
      document: (rendered) =>
        `<!doctype html><html><head>${rendered.head}</head><body><div id="app">${rendered.html}</div></body></html>`,
    }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(AppConfig.testLayer(), Db.fromD1(d1), Auth.testLayer())
      )
    );
    const handler = HttpRouter.toWebHandler(layer, { disableLogger: true });
    await handler.ready();
    try {
      const matRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Perla Consignación",
            category: "pearl",
            supplierName: "Once Perlas",
            unit: "pcs",
            stockQtyMillis: toQtyMillis(100),
            lowStockThresholdMillis: toQtyMillis(10),
            currentUnitCostMicros: toCostMicros(200),
          }),
        })
      );
      expect(matRes.status).toBe(201);
      const mat = (await matRes.json()) as { readonly id: string };

      const purchaseRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${mat.id}/purchases`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            quantityMillis: toQtyMillis(50),
            totalCostMicros: toCostMicros(10_000),
            supplierName: "Once Perlas",
          }),
        })
      );
      expect(purchaseRes.status).toBe(201);

      const desRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Collar Consignación",
            category: "necklace",
            wholesalePriceMicros: toCostMicros(15_000),
            retailPriceMicros: toCostMicros(24_000),
            recipe: [{ materialId: mat.id, qtyPerUnitMillis: toQtyMillis(10) }],
          }),
        })
      );
      expect(desRes.status).toBe(201);
      const des = (await desRes.json()) as {
        readonly design: { readonly id: string };
      };

      const buildRes = await handler.handler(
        new Request(`${ORIGIN}/api/builds`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ designId: des.design.id, quantityBuilt: 5 }),
        })
      );
      expect(buildRes.status).toBe(201);

      const toLocalRes = await handler.handler(
        new Request(`${ORIGIN}/api/local-transfers`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            direction: "to_local",
            items: [{ designId: des.design.id, quantity: 3 }],
            notes: "Showroom Palermo",
          }),
        })
      );
      expect(toLocalRes.status).toBe(201);
      const toLocalBody = (await toLocalRes.json()) as {
        readonly transfers: ReadonlyArray<{
          readonly studioBalanceAfter: number;
          readonly localBalanceAfter: number;
        }>;
      };
      expect(toLocalBody.transfers[0]?.studioBalanceAfter).toBe(2);
      expect(toLocalBody.transfers[0]?.localBalanceAfter).toBe(3);

      const overTransferRes = await handler.handler(
        new Request(`${ORIGIN}/api/local-transfers`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            direction: "to_local",
            items: [{ designId: des.design.id, quantity: 5 }],
          }),
        })
      );
      expect(overTransferRes.status).toBe(409);

      const localSaleRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            designId: des.design.id,
            quantitySold: 2,
            channel: "wholesale",
            stockSource: "local",
            unitPriceMicros: toCostMicros(15_000),
          }),
        })
      );
      expect(localSaleRes.status).toBe(201);
      const localSale = (await localSaleRes.json()) as {
        readonly id: string;
        readonly stockSource: string;
      };
      expect(localSale.stockSource).toBe("local");

      const voidLocalRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales/${localSale.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidLocalRes.status).toBe(200);
      const voidLocalAgain = await handler.handler(
        new Request(`${ORIGIN}/api/sales/${localSale.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidLocalAgain.status).toBe(409);

      const fromLocalRes = await handler.handler(
        new Request(`${ORIGIN}/api/local-transfers`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            direction: "from_local",
            items: [{ designId: des.design.id, quantity: 1 }],
          }),
        })
      );
      expect(fromLocalRes.status).toBe(201);
      const fromLocalBody = (await fromLocalRes.json()) as {
        readonly transfers: ReadonlyArray<{
          readonly studioBalanceAfter: number;
          readonly localBalanceAfter: number;
        }>;
      };
      expect(fromLocalBody.transfers[0]?.studioBalanceAfter).toBe(3);
      expect(fromLocalBody.transfers[0]?.localBalanceAfter).toBe(2);

      const catComRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            clientName: "Martina G.",
            kind: "catalog",
            designId: des.design.id,
            quantity: 1,
            unitPriceMicros: toCostMicros(26_000),
            notes: "42 cm",
          }),
        })
      );
      expect(catComRes.status).toBe(201);
      const catCom = (await catComRes.json()) as { readonly id: string };

      const buildCatComRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${catCom.id}/build`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(buildCatComRes.status).toBe(200);
      const builtCatCom = (await buildCatComRes.json()) as {
        readonly status: string;
        readonly materialsDeducted: boolean;
      };
      expect(builtCatCom.status).toBe("ready");
      expect(builtCatCom.materialsDeducted).toBeTruthy();

      const deliverCatComRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${catCom.id}/deliver`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({}),
        })
      );
      expect(deliverCatComRes.status).toBe(200);
      const deliveredCat = (await deliverCatComRes.json()) as {
        readonly commission: { readonly status: string };
        readonly sale: {
          readonly id: string;
          readonly channel: string;
          readonly stockSource: string;
          readonly clientName: string;
        };
      };
      expect(deliveredCat.commission.status).toBe("delivered");
      expect(deliveredCat.sale.channel).toBe("direct");
      expect(deliveredCat.sale.stockSource).toBe("commission");
      expect(deliveredCat.sale.clientName).toBe("Martina G.");

      const voidComSaleRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales/${deliveredCat.sale.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidComSaleRes.status).toBe(200);

      const cancelCatComRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${catCom.id}/cancel`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(cancelCatComRes.status).toBe(200);
      const cancelAgainRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${catCom.id}/cancel`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(cancelAgainRes.status).toBe(409);

      const customComRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            clientName: "Sofi R.",
            kind: "custom",
            title: "Pulsera piedra verde + dije luna",
            quantity: 1,
            unitPriceMicros: toCostMicros(22_000),
            materials: [{ materialId: mat.id, qtyMillis: toQtyMillis(5) }],
          }),
        })
      );
      expect(customComRes.status).toBe(201);
      const customCom = (await customComRes.json()) as { readonly id: string };

      const buildCustomRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${customCom.id}/build`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(buildCustomRes.status).toBe(200);

      const deliverCustomRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${customCom.id}/deliver`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({}),
        })
      );
      expect(deliverCustomRes.status).toBe(200);
      const deliveredCustom = (await deliverCustomRes.json()) as {
        readonly sale: {
          readonly isCustom: boolean;
          readonly totalRevenueMicros: number;
          readonly totalCostMicros: number;
        };
      };
      expect(deliveredCustom.sale.isCustom).toBeTruthy();
      expect(deliveredCustom.sale.totalRevenueMicros).toBe(
        toCostMicros(22_000)
      );
      expect(deliveredCustom.sale.totalCostMicros).toBe(toCostMicros(1000));

      const expRes = await handler.handler(
        new Request(`${ORIGIN}/api/expenses`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            title: "Bolsitas y tarjetas",
            amountMicros: toCostMicros(4500),
            category: "packaging",
          }),
        })
      );
      expect(expRes.status).toBe(201);
      const exp = (await expRes.json()) as { readonly id: string };

      const wsRes = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      expect(wsRes.status).toBe(200);
      const ws = (await wsRes.json()) as {
        readonly salesDailyProfitSeries: ReadonlyArray<{
          readonly soldQty: number;
        }>;
        readonly expensesMonthlyRollups: ReadonlyArray<{
          readonly totalAmountMicros: number;
        }>;
        readonly materialPurchasesMonthlyRollups: ReadonlyArray<{
          readonly totalCostMicros: number;
        }>;
        readonly expenses: ReadonlyArray<{ readonly id: string }>;
      };
      expect(ws.salesDailyProfitSeries.length).toBeGreaterThan(0);
      expect(
        ws.expensesMonthlyRollups.some(
          (r) => r.totalAmountMicros >= toCostMicros(4500)
        )
      ).toBeTruthy();
      expect(
        ws.materialPurchasesMonthlyRollups.some(
          (r) => r.totalCostMicros >= toCostMicros(10_000)
        )
      ).toBeTruthy();
      expect(ws.expenses.some((e) => e.id === exp.id)).toBeTruthy();

      const voidExpRes = await handler.handler(
        new Request(`${ORIGIN}/api/expenses/${exp.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidExpRes.status).toBe(200);
    } finally {
      await handler.dispose();
    }
  });

  it("prevents concurrent commission build, deliver, and cancel races and handles month-end 3m sales filter", async () => {
    let pendingBatchGate: {
      readonly hit: Deferred.Deferred<boolean>;
      readonly release: Deferred.Deferred<boolean>;
    } | null = null;
    const interceptableD1 = new Proxy(d1, {
      get(target, prop, receiver) {
        if (prop === "batch") {
          return async <T = unknown>(
            statements: ReadonlyArray<D1PreparedStatement>
          ) => {
            if (pendingBatchGate !== null) {
              const gate = pendingBatchGate;
              pendingBatchGate = null;
              Effect.runSync(Deferred.succeed(gate.hit, true));
              await Effect.runPromise(Deferred.await(gate.release));
            }
            return await target.batch<T>([...statements]);
          };
        }
        const value: unknown = Reflect.get(target, prop, receiver);
        if (typeof value === "function") {
          const bound: unknown = value.bind(target);
          return bound;
        }
        return value;
      },
    });

    const layer = makeServerRouterLayer({
      document: (rendered) =>
        `<!doctype html><html><head>${rendered.head}</head><body><div id="app">${rendered.html}</div></body></html>`,
    }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          AppConfig.testLayer(),
          Db.fromD1(interceptableD1),
          Auth.testLayer()
        )
      )
    );
    const handler = HttpRouter.toWebHandler(layer, { disableLogger: true });
    await handler.ready();
    try {
      const matRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Cadena Carrera",
            category: "chain",
            supplierName: "Once",
            unit: "pcs",
            stockQtyMillis: toQtyMillis(100),
            lowStockThresholdMillis: toQtyMillis(5),
            currentUnitCostMicros: toCostMicros(100),
          }),
        })
      );
      expect(matRes.status).toBe(201);
      const mat = (await matRes.json()) as { readonly id: string };

      // 1. Overlapping buildCommission: only one succeeds, stock deducted once (100 -> 90)
      const c1Res = await handler.handler(
        new Request(`${ORIGIN}/api/commissions`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            clientName: "Race 1",
            kind: "custom",
            title: "Pulsera Race 1",
            quantity: 1,
            unitPriceMicros: toCostMicros(20_000),
            materials: [{ materialId: mat.id, qtyMillis: toQtyMillis(10) }],
          }),
        })
      );
      const c1 = (await c1Res.json()) as { readonly id: string };
      const [b1, b2] = await Promise.all([
        handler.handler(
          new Request(`${ORIGIN}/api/commissions/${c1.id}/build`, {
            method: "POST",
            headers: { origin: ORIGIN },
          })
        ),
        handler.handler(
          new Request(`${ORIGIN}/api/commissions/${c1.id}/build`, {
            method: "POST",
            headers: { origin: ORIGIN },
          })
        ),
      ]);
      expect([b1.status, b2.status].toSorted((a, b) => a - b)).toEqual([
        200, 409,
      ]);

      const matAfterBuild = await d1
        .prepare("SELECT stock_qty_millis FROM materials WHERE id = ?")
        .bind(mat.id)
        .first<{ readonly stock_qty_millis: number }>();
      expect(matAfterBuild?.stock_qty_millis).toBe(toQtyMillis(90));

      // 2. Overlapping deliverCommission: only one active sale created
      const [dRes1, dRes2] = await Promise.all([
        handler.handler(
          new Request(`${ORIGIN}/api/commissions/${c1.id}/deliver`, {
            method: "POST",
            headers: { "content-type": "application/json", origin: ORIGIN },
            body: JSON.stringify({}),
          })
        ),
        handler.handler(
          new Request(`${ORIGIN}/api/commissions/${c1.id}/deliver`, {
            method: "POST",
            headers: { "content-type": "application/json", origin: ORIGIN },
            body: JSON.stringify({}),
          })
        ),
      ]);
      expect([dRes1.status, dRes2.status].toSorted((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      const salesCount = await d1
        .prepare(
          "SELECT COUNT(*) AS cnt FROM design_sales WHERE commission_id = ? AND status = 'active'"
        )
        .bind(c1.id)
        .first<{ readonly cnt: number }>();
      expect(salesCount?.cnt).toBe(1);

      // 3. Overlapping deliver vs cancel on a ready commission: mutually exclusive
      const c2Res = await handler.handler(
        new Request(`${ORIGIN}/api/commissions`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            clientName: "Race 2",
            kind: "custom",
            title: "Pulsera Race 2",
            quantity: 1,
            unitPriceMicros: toCostMicros(20_000),
            materials: [{ materialId: mat.id, qtyMillis: toQtyMillis(10) }],
          }),
        })
      );
      const c2 = (await c2Res.json()) as { readonly id: string };
      const bC2 = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${c2.id}/build`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      // Stock is now 80.
      expect(bC2.status).toBe(200);

      const [delC2, canC2] = await Promise.all([
        handler.handler(
          new Request(`${ORIGIN}/api/commissions/${c2.id}/deliver`, {
            method: "POST",
            headers: { "content-type": "application/json", origin: ORIGIN },
            body: JSON.stringify({}),
          })
        ),
        handler.handler(
          new Request(`${ORIGIN}/api/commissions/${c2.id}/cancel`, {
            method: "POST",
            headers: { origin: ORIGIN },
          })
        ),
      ]);
      expect([delC2.status, canC2.status].toSorted((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      const matAfterRace2 = await d1
        .prepare("SELECT stock_qty_millis FROM materials WHERE id = ?")
        .bind(mat.id)
        .first<{ readonly stock_qty_millis: number }>();
      const expectedAfterRace2 =
        delC2.status === 200 ? toQtyMillis(80) : toQtyMillis(90);
      expect(matAfterRace2?.stock_qty_millis).toBe(expectedAfterRace2);

      // 4. Overlapping build vs cancel on a pending commission: stock stays consistent
      const c3Res = await handler.handler(
        new Request(`${ORIGIN}/api/commissions`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            clientName: "Race 3",
            kind: "custom",
            title: "Pulsera Race 3",
            quantity: 1,
            unitPriceMicros: toCostMicros(20_000),
            materials: [{ materialId: mat.id, qtyMillis: toQtyMillis(10) }],
          }),
        })
      );
      const c3 = (await c3Res.json()) as { readonly id: string };
      const [bC3, canC3] = await Promise.all([
        handler.handler(
          new Request(`${ORIGIN}/api/commissions/${c3.id}/build`, {
            method: "POST",
            headers: { origin: ORIGIN },
          })
        ),
        handler.handler(
          new Request(`${ORIGIN}/api/commissions/${c3.id}/cancel`, {
            method: "POST",
            headers: { origin: ORIGIN },
          })
        ),
      ]);
      expect([bC3.status, canC3.status].toSorted((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      const matAfterRace3 = await d1
        .prepare("SELECT stock_qty_millis FROM materials WHERE id = ?")
        .bind(mat.id)
        .first<{ readonly stock_qty_millis: number }>();
      const expectedAfterRace3 =
        bC3.status === 200
          ? expectedAfterRace2 - toQtyMillis(10)
          : expectedAfterRace2;
      expect(matAfterRace3?.stock_qty_millis).toBe(expectedAfterRace3);

      // 5. Verify 3-month sales filter route runs without SQL overflow
      const sales3mRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales?month=__3m__`)
      );
      expect(sales3mRes.status).toBe(200);
      const sales3m = (await sales3mRes.json()) as {
        readonly sales: ReadonlyArray<{ readonly id: string }>;
      };
      expect(sales3m.sales.length).toBeGreaterThanOrEqual(1);

      // 6. Active custom commissions protect their materials against delete and archive
      const cProtectRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            clientName: "Protegida",
            kind: "custom",
            title: "Collar Protegido",
            quantity: 1,
            unitPriceMicros: toCostMicros(25_000),
            materials: [{ materialId: mat.id, qtyMillis: toQtyMillis(5) }],
          }),
        })
      );
      expect(cProtectRes.status).toBe(201);
      const cProtect = (await cProtectRes.json()) as { readonly id: string };

      const delMatBlocked = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${mat.id}`, {
          method: "DELETE",
          headers: { origin: ORIGIN },
        })
      );
      expect(delMatBlocked.status).toBe(400);

      const archMatBlocked = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${mat.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ archived: true }),
        })
      );
      expect(archMatBlocked.status).toBe(400);

      const cancelProtect = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${cProtect.id}/cancel`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(cancelProtect.status).toBe(200);

      // 7. Reject unsafe monetary inputs so workspace rollups can never overflow SQLite INT64
      const unsafeCommRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            clientName: "Overflow",
            kind: "custom",
            title: "Costo Invalido",
            quantity: 1,
            unitPriceMicros: toCostMicros(10_000),
            manualCostMicros: 5_000_000_000_000_000_000,
          }),
        })
      );
      expect(unsafeCommRes.status).toBe(400);

      const wsHealthy = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      expect(wsHealthy.status).toBe(200);

      // 8. Period-filtered and cursor-paginated expenses return older months past the global page size
      await d1
        .prepare(
          `INSERT INTO shop_expenses (id, title, amount_micros, category, notes, incurred_at, status, voided_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL),
                  (?, ?, ?, ?, ?, ?, ?, NULL),
                  (?, ?, ?, ?, ?, ?, ?, NULL)`
        )
        .bind(
          "exp-old-1",
          "Envio viejo 1",
          toCostMicros(1000),
          "shipping",
          "",
          "2025-01-10T15:00:00.000Z",
          "active",
          "exp-old-2",
          "Envio viejo 2",
          toCostMicros(2000),
          "shipping",
          "",
          "2025-01-12T15:00:00.000Z",
          "active",
          "exp-old-3",
          "Envio viejo 3",
          toCostMicros(3000),
          "shipping",
          "",
          "2025-01-15T15:00:00.000Z",
          "active"
        )
        .run();

      const expPage1Res = await handler.handler(
        new Request(`${ORIGIN}/api/expenses?month=2025-01&limit=2`)
      );
      expect(expPage1Res.status).toBe(200);
      const expPage1 = (await expPage1Res.json()) as {
        readonly expenses: ReadonlyArray<{
          readonly id: string;
          readonly incurredAt: string;
        }>;
        readonly hasMore: boolean;
      };
      expect(expPage1.expenses.map((e) => e.id)).toEqual([
        "exp-old-3",
        "exp-old-2",
      ]);
      expect(expPage1.hasMore).toBeTruthy();

      const lastP1 = expPage1.expenses.at(-1);
      const expPage2Res = await handler.handler(
        new Request(
          `${ORIGIN}/api/expenses?month=2025-01&limit=2&cursorIncurredAt=${encodeURIComponent(lastP1?.incurredAt ?? "")}&cursorId=${encodeURIComponent(lastP1?.id ?? "")}`
        )
      );
      expect(expPage2Res.status).toBe(200);
      const expPage2 = (await expPage2Res.json()) as {
        readonly expenses: ReadonlyArray<{ readonly id: string }>;
        readonly hasMore: boolean;
      };
      expect(expPage2.expenses.map((e) => e.id)).toEqual(["exp-old-1"]);
      expect(expPage2.hasMore).toBeFalsy();

      // 9. Deliver -> delete material -> void sale -> cancel restores material visibly in workspace
      const matTempRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Broche Reapertura",
            category: "clasp",
            supplierName: "Proveedor",
            unit: "pcs",
            stockQtyMillis: toQtyMillis(20),
            lowStockThresholdMillis: 0,
            currentUnitCostMicros: toCostMicros(500),
          }),
        })
      );
      expect(matTempRes.status).toBe(201);
      const matTemp = (await matTempRes.json()) as { readonly id: string };

      const cReopenRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            clientName: "Reapertura",
            kind: "custom",
            title: "Collar Reapertura",
            quantity: 1,
            unitPriceMicros: toCostMicros(15_000),
            materials: [{ materialId: matTemp.id, qtyMillis: toQtyMillis(4) }],
          }),
        })
      );
      expect(cReopenRes.status).toBe(201);
      const cReopen = (await cReopenRes.json()) as { readonly id: string };

      const buildReopenRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${cReopen.id}/build`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(buildReopenRes.status).toBe(200);
      const delivReopenRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${cReopen.id}/deliver`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({}),
        })
      );
      expect(delivReopenRes.status).toBe(200);
      const delivReopen = (await delivReopenRes.json()) as {
        readonly sale: { readonly id: string };
      };

      const delTempMatRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${matTemp.id}`, {
          method: "DELETE",
          headers: { origin: ORIGIN },
        })
      );
      expect(delTempMatRes.status).toBe(200);

      const pauseNextBatch = () => {
        const hit = Deferred.makeUnsafe<boolean>();
        const release = Deferred.makeUnsafe<boolean>();
        pendingBatchGate = { hit, release };
        return {
          waitUntilPaused: async () => {
            await Effect.runPromise(Deferred.await(hit));
          },
          release: () => {
            Effect.runSync(Deferred.succeed(release, true));
          },
        };
      };

      // Interleaving A: delayed explicit archive PATCH (read while archived) completes after voidSale reopens commission -> must fail 400
      const gateA = pauseNextBatch();
      const delayedArchivePromise = handler.handler(
        new Request(`${ORIGIN}/api/materials/${matTemp.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ archived: true }),
        })
      );
      await gateA.waitUntilPaused();

      const voidReopenRes = await handler.handler(
        new Request(`${ORIGIN}/api/sales/${delivReopen.sale.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidReopenRes.status).toBe(200);

      gateA.release();
      const delayedArchiveRes = await delayedArchivePromise;
      expect(delayedArchiveRes.status).toBe(400);

      const matAfterOverlap = await d1
        .prepare("SELECT archived_at FROM materials WHERE id = ?")
        .bind(matTemp.id)
        .first<{ readonly archived_at: string | null }>();
      expect(matAfterOverlap?.archived_at).toBeNull();

      // Re-deliver and delete material so Interleaving B deterministically reads a non-null archived_at
      const redeliverRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${cReopen.id}/deliver`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({}),
        })
      );
      expect(redeliverRes.status).toBe(200);
      const redeliver = (await redeliverRes.json()) as {
        readonly sale: { readonly id: string };
      };
      const delTempMatAgainRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${matTemp.id}`, {
          method: "DELETE",
          headers: { origin: ORIGIN },
        })
      );
      expect(delTempMatAgainRes.status).toBe(200);

      // Interleaving B: delayed notes-only PATCH (read while archived) completes after voidSale + cancelCommission -> preserves unarchived + 20 stock
      const gateB = pauseNextBatch();
      const delayedNotesPromise = handler.handler(
        new Request(`${ORIGIN}/api/materials/${matTemp.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ notes: "Nota concurrente" }),
        })
      );
      await gateB.waitUntilPaused();

      const voidReopenRes2 = await handler.handler(
        new Request(`${ORIGIN}/api/sales/${redeliver.sale.id}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(voidReopenRes2.status).toBe(200);

      const cancelReopenRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${cReopen.id}/cancel`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(cancelReopenRes.status).toBe(200);

      gateB.release();
      const delayedNotesRes = await delayedNotesPromise;
      expect(delayedNotesRes.status).toBe(200);
      const delayedNotesMat = (await delayedNotesRes.json()) as {
        readonly archivedAt: string | null;
        readonly stockQtyMillis: number;
        readonly notes: string;
      };
      expect(delayedNotesMat.archivedAt).toBeNull();
      expect(delayedNotesMat.stockQtyMillis).toBe(toQtyMillis(20));
      expect(delayedNotesMat.notes).toBe("Nota concurrente");

      const matRestored = await d1
        .prepare(
          "SELECT stock_qty_millis, archived_at, notes FROM materials WHERE id = ?"
        )
        .bind(matTemp.id)
        .first<{
          readonly stock_qty_millis: number;
          readonly archived_at: string | null;
          readonly notes: string;
        }>();
      expect(matRestored?.archived_at).toBeNull();
      expect(matRestored?.stock_qty_millis).toBe(toQtyMillis(20));
      expect(matRestored?.notes).toBe("Nota concurrente");

      // 10. buildCommission rejects recalculated cost exceeding MAX_MONEY_MICROS before deducting stock
      const cCostRes = await handler.handler(
        new Request(`${ORIGIN}/api/commissions`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            clientName: "Costo Alto",
            kind: "custom",
            title: "Collar Costo Alto",
            quantity: 1,
            unitPriceMicros: toCostMicros(10_000),
            materials: [{ materialId: matTemp.id, qtyMillis: toQtyMillis(2) }],
          }),
        })
      );
      expect(cCostRes.status).toBe(201);
      const cCost = (await cCostRes.json()) as { readonly id: string };

      await d1
        .prepare(
          "UPDATE materials SET current_unit_cost_micros = ? WHERE id = ?"
        )
        .bind(6_000_000_000_000, matTemp.id)
        .run();

      const buildTooExpensive = await handler.handler(
        new Request(`${ORIGIN}/api/commissions/${cCost.id}/build`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(buildTooExpensive.status).toBe(400);
      const matUnchanged = await d1
        .prepare("SELECT stock_qty_millis FROM materials WHERE id = ?")
        .bind(matTemp.id)
        .first<{ readonly stock_qty_millis: number }>();
      expect(matUnchanged?.stock_qty_millis).toBe(toQtyMillis(20));
    } finally {
      await handler.dispose();
    }
  });

  it("loads /api/workspace and SSR / in a single batched D1 round-trip without duplicating auth", async () => {
    let batchCalls = 0;
    let batchedStatements = 0;
    let preparedStatements = 0;
    let authCalls = 0;

    const countingD1 = new Proxy(d1, {
      get(targetObj, prop, receiver) {
        if (prop === "prepare") {
          return (query: string) => {
            preparedStatements += 1;
            return targetObj.prepare(query);
          };
        }
        if (prop === "batch") {
          return async <T = unknown>(
            statements: ReadonlyArray<D1PreparedStatement>
          ) => {
            batchCalls += 1;
            batchedStatements += statements.length;
            return await targetObj.batch<T>([...statements]);
          };
        }
        const value: unknown = Reflect.get(targetObj, prop, receiver);
        if (typeof value === "function") {
          const bound: unknown = value.bind(targetObj);
          return bound;
        }
        return value;
      },
    });

    const countingAuthLayer = Layer.succeed(Auth, {
      isConfigured: Effect.succeed(true),
      authenticateRequest: () =>
        Effect.sync(() => {
          authCalls += 1;
          return {
            _tag: "Authenticated" as const,
            user: {
              email: "maker@example.com",
              displayName: "Shop Maker",
              expiresAt: "2027-12-12T00:00:00.000Z",
            },
            refreshCookieHeader: Option.none(),
          };
        }),
      startGoogleOAuth: () =>
        Effect.succeed({
          redirectUrl: "https://accounts.google.com/o/oauth2/v2/auth",
          setCookieHeader:
            "warehouse_oauth_tx=test; Path=/auth/google; HttpOnly",
        }),
      handleGoogleCallback: () =>
        Effect.succeed({
          redirectUrl: "/",
          setCookies: ["warehouse_session=test; Path=/; HttpOnly"],
        }),
      logout: () =>
        Effect.succeed({
          clearCookieHeader: "warehouse_session=; Path=/; HttpOnly; Max-Age=0",
        }),
    });

    const appLayer = makeServerRouterLayer({
      document: (rendered) =>
        `<!doctype html><html><head>${rendered.head}</head><body><div id="app">${rendered.html}</div><script type="application/json" id="state">${JSON.stringify(rendered.state)}</script></body></html>`,
    }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          AppConfig.testLayer(),
          Db.fromD1(countingD1),
          countingAuthLayer
        )
      )
    );

    const handler = HttpRouter.toWebHandler(appLayer, { disableLogger: true });
    await handler.ready();
    try {
      // 1. /api/workspace: 1 auth call (middleware only) + 1 D1 batch round-trip
      batchCalls = 0;
      batchedStatements = 0;
      preparedStatements = 0;
      authCalls = 0;
      const wsRes = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      expect(wsRes.status).toBe(200);
      const ws = (await wsRes.json()) as {
        readonly user: { readonly email: string } | null;
        readonly materials: ReadonlyArray<unknown>;
      };
      expect(ws.user?.email).toBe("maker@example.com");
      expect(authCalls).toBe(1);
      expect(batchCalls).toBe(1);
      expect(batchedStatements).toBe(preparedStatements);

      // 2. /api/me: reuses middleware session user (no second auth call)
      authCalls = 0;
      const meRes = await handler.handler(new Request(`${ORIGIN}/api/me`));
      expect(meRes.status).toBe(200);
      expect(await meRes.json()).toMatchObject({ email: "maker@example.com" });
      expect(authCalls).toBe(1);

      // 3. SSR GET /: 1 auth call + 1 D1 batch round-trip, hydrated query embedded in #state
      batchCalls = 0;
      batchedStatements = 0;
      preparedStatements = 0;
      authCalls = 0;
      const htmlRes = await handler.handler(new Request(`${ORIGIN}/`));
      expect(htmlRes.status).toBe(200);
      const html = await htmlRes.text();
      expect(authCalls).toBe(1);
      expect(batchCalls).toBe(1);
      expect(batchedStatements).toBe(preparedStatements);
      expect(html).toContain("warehouse/Workspace");
      expect(html).toContain("maker@example.com");

      // 4. Multi-day sales and expenses in the same month (including across Argentina UTC-3 midnight)
      //    must produce separate daily points rather than collapsing to one row per month.
      await d1.batch([
        d1.prepare(
          `INSERT INTO design_sales (id, design_id, design_name, quantity_sold, channel, stock_source, commission_id, client_name, is_custom, unit_price_micros, total_revenue_micros, unit_cost_micros, total_cost_micros, status, notes, sold_at, voided_at)
           VALUES ('sale-day-1', 'des-multi', 'Collar Multi', 1, 'direct', 'studio', NULL, '', 0, 5000000, 5000000, 1000000, 1000000, 'active', '', '2026-10-16T01:30:00.000Z', NULL)`
        ),
        d1.prepare(
          `INSERT INTO design_sales (id, design_id, design_name, quantity_sold, channel, stock_source, commission_id, client_name, is_custom, unit_price_micros, total_revenue_micros, unit_cost_micros, total_cost_micros, status, notes, sold_at, voided_at)
           VALUES ('sale-day-2', 'des-multi', 'Collar Multi', 2, 'direct', 'studio', NULL, '', 0, 5000000, 10000000, 1000000, 2000000, 'active', '', '2026-10-16T15:00:00.000Z', NULL)`
        ),
        d1.prepare(
          `INSERT INTO shop_expenses (id, title, amount_micros, category, notes, incurred_at, status, voided_at)
           VALUES ('exp-day-1', 'Bolsas dia 1', 1500000, 'packaging', '', '2026-10-16T01:00:00.000Z', 'active', NULL)`
        ),
        d1.prepare(
          `INSERT INTO shop_expenses (id, title, amount_micros, category, notes, incurred_at, status, voided_at)
           VALUES ('exp-day-2', 'Envio dia 2', 2500000, 'shipping', '', '2026-10-16T18:00:00.000Z', 'active', NULL)`
        ),
      ]);

      batchCalls = 0;
      batchedStatements = 0;
      preparedStatements = 0;
      const multiDayRes = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      expect(multiDayRes.status).toBe(200);
      expect(batchCalls).toBe(1);
      expect(batchedStatements).toBe(preparedStatements);
      const multiDayWs = (await multiDayRes.json()) as {
        readonly salesDailyProfitSeries: ReadonlyArray<{
          readonly dayKey: string;
          readonly soldQty: number;
          readonly directRevenueMicros: number;
        }>;
        readonly expensesDailySeries: ReadonlyArray<{
          readonly dayKey: string;
          readonly totalAmountMicros: number;
        }>;
      };
      const octSales = multiDayWs.salesDailyProfitSeries.filter((p) =>
        p.dayKey.startsWith("2026-10-")
      );
      expect(octSales).toEqual([
        expect.objectContaining({
          dayKey: "2026-10-16",
          soldQty: 2,
          directRevenueMicros: 10_000_000,
        }),
        expect.objectContaining({
          dayKey: "2026-10-15",
          soldQty: 1,
          directRevenueMicros: 5_000_000,
        }),
      ]);
      const octExpenses = multiDayWs.expensesDailySeries.filter((p) =>
        p.dayKey.startsWith("2026-10-")
      );
      expect(octExpenses).toEqual([
        expect.objectContaining({
          dayKey: "2026-10-16",
          totalAmountMicros: 2_500_000,
        }),
        expect.objectContaining({
          dayKey: "2026-10-15",
          totalAmountMicros: 1_500_000,
        }),
      ]);

      // Clean up inserted synthetic multi-day rows
      await d1.batch([
        d1.prepare(
          "DELETE FROM design_sales WHERE id IN ('sale-day-1', 'sale-day-2')"
        ),
        d1.prepare(
          "DELETE FROM shop_expenses WHERE id IN ('exp-day-1', 'exp-day-2')"
        ),
      ]);
    } finally {
      await handler.dispose();
    }
  });

  it("replaces and deletes materials atomically across recipes with merges, unit changes, and guards", async () => {
    const layer = makeServerRouterLayer({
      document: (rendered) =>
        `<!doctype html><html><head>${rendered.head}</head><body><div id="app">${rendered.html}</div></body></html>`,
    }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(AppConfig.testLayer(), Db.fromD1(d1), Auth.testLayer())
      )
    );
    const handler = HttpRouter.toWebHandler(layer, { disableLogger: true });
    await handler.ready();

    const createdMaterialIds: Array<string> = [];
    const createdDesignIds: Array<string> = [];
    const createdBuildIds: Array<string> = [];
    const createdSaleIds: Array<string> = [];
    const createdCommissionIds: Array<string> = [];

    const postJson = async (urlPath: string, body: unknown) =>
      await handler.handler(
        new Request(`${ORIGIN}${urlPath}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify(body),
        })
      );

    try {
      const createMat = async (payload: Record<string, unknown>) => {
        const res = await postJson("/api/materials", payload);
        expect(res.status).toBe(201);
        const body = (await res.json()) as {
          readonly id: string;
          readonly name: string;
        };
        createdMaterialIds.push(body.id);
        return body;
      };

      const createDesign = async (payload: Record<string, unknown>) => {
        const res = await postJson("/api/designs", payload);
        expect(res.status).toBe(201);
        const body = (await res.json()) as {
          readonly design: { readonly id: string; readonly name: string };
        };
        createdDesignIds.push(body.design.id);
        return body;
      };

      // 1. Same-unit swap across 2 designs (one plain swap + one overlapping merge)
      const oldPearl = await createMat({
        name: "Replace Old Pearl",
        category: "pearl",
        supplierName: "Once Test",
        supplierCode: "ROP-1",
        unit: "pcs",
        stockQtyMillis: toQtyMillis(50),
        lowStockThresholdMillis: toQtyMillis(10),
        currentUnitCostMicros: toCostMicros(100),
      });
      const newPearl = await createMat({
        name: "Replace New Pearl",
        category: "pearl",
        supplierName: "Once Test",
        supplierCode: "RNP-1",
        unit: "pcs",
        stockQtyMillis: toQtyMillis(40),
        lowStockThresholdMillis: toQtyMillis(10),
        currentUnitCostMicros: toCostMicros(250),
      });
      const chainCm = await createMat({
        name: "Replace Chain Cm",
        category: "chain",
        supplierName: "Libertad Test",
        supplierCode: "RCM-1",
        unit: "cm",
        stockQtyMillis: toQtyMillis(200),
        lowStockThresholdMillis: toQtyMillis(20),
        currentUnitCostMicros: toCostMicros(50),
      });

      const purchaseRes = await postJson(
        `/api/materials/${oldPearl.id}/purchases`,
        {
          quantityMillis: toQtyMillis(10),
          totalCostMicros: toCostMicros(1000),
          notes: "Compra previa",
        }
      );
      expect(purchaseRes.status).toBe(201);

      const dSwap = await createDesign({
        name: "Replace Design Swap",
        category: "necklace",
        retailPriceMicros: toCostMicros(10_000),
        recipe: [
          {
            materialId: oldPearl.id,
            qtyPerUnitMillis: toQtyMillis(10),
            notes: "Nota vieja",
          },
        ],
      });
      const dMerge = await createDesign({
        name: "Replace Design Merge",
        category: "bracelet",
        retailPriceMicros: toCostMicros(12_000),
        recipe: [
          {
            materialId: oldPearl.id,
            qtyPerUnitMillis: toQtyMillis(10),
            notes: "Nota vieja merge",
          },
          {
            materialId: newPearl.id,
            qtyPerUnitMillis: toQtyMillis(4),
            notes: "Nota nueva",
          },
        ],
      });

      // Log a historical build referencing oldPearl before replacing
      const buildRes = await postJson("/api/builds", {
        designId: dSwap.design.id,
        quantityBuilt: 1,
        notes: "Build previo al reemplazo",
      });
      expect(buildRes.status).toBe(201);
      const buildBody = (await buildRes.json()) as {
        readonly id: string;
        readonly totalCostMicros: number;
      };
      createdBuildIds.push(buildBody.id);

      // Record a historical sale referencing dSwap before replacing
      const saleRes = await postJson("/api/sales", {
        designId: dSwap.design.id,
        quantitySold: 1,
        channel: "direct",
        unitPriceMicros: toCostMicros(10_000),
      });
      expect(saleRes.status).toBe(201);
      const saleBody = (await saleRes.json()) as {
        readonly id: string;
        readonly totalRevenueMicros: number;
        readonly totalCostMicros: number;
      };
      createdSaleIds.push(saleBody.id);

      // Snapshot purchase rollups and build snapshots before replacing
      const wsBeforeRes = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      const wsBefore = (await wsBeforeRes.json()) as {
        readonly materialPurchasesMonthlyRollups: ReadonlyArray<{
          readonly monthKey: string;
          readonly totalCostMicros: number;
        }>;
        readonly recentBuilds: ReadonlyArray<{
          readonly id: string;
          readonly totalCostMicros: number;
          readonly snapshots: ReadonlyArray<{
            readonly materialId: string;
            readonly qtyDeductedMillis: number;
            readonly unitCostMicros: number;
          }>;
        }>;
        readonly sales: ReadonlyArray<{
          readonly id: string;
          readonly totalRevenueMicros: number;
          readonly totalCostMicros: number;
        }>;
      };
      const buildBefore = wsBefore.recentBuilds.find(
        (b) => b.id === buildBody.id
      );
      const saleBefore = wsBefore.sales.find((s) => s.id === saleBody.id);
      expect(buildBefore).toBeDefined();
      expect(saleBefore).toBeDefined();

      // Guard: self-replacement -> 400
      const selfRes = await postJson(
        `/api/materials/${oldPearl.id}/replace-and-delete`,
        { replacementMaterialId: oldPearl.id }
      );
      expect(selfRes.status).toBe(400);

      // Guard: missing target -> 404
      const missingTargetRes = await postJson(
        `/api/materials/${oldPearl.id}/replace-and-delete`,
        { replacementMaterialId: "mat-does-not-exist" }
      );
      expect(missingTargetRes.status).toBe(404);

      // Guard: missing source -> 404
      const missingSourceRes = await postJson(
        "/api/materials/mat-does-not-exist/replace-and-delete",
        { replacementMaterialId: newPearl.id }
      );
      expect(missingSourceRes.status).toBe(404);

      // Guard: active pending catalog commission -> 400 and no partial swap
      const catalogCommRes = await postJson("/api/commissions", {
        clientName: "Clienta Catalog",
        kind: "catalog",
        designId: dSwap.design.id,
        quantity: 1,
        unitPriceMicros: toCostMicros(10_000),
      });
      expect(catalogCommRes.status).toBe(201);
      const catalogComm = (await catalogCommRes.json()) as {
        readonly id: string;
      };
      createdCommissionIds.push(catalogComm.id);

      const blockedCatalogRes = await postJson(
        `/api/materials/${oldPearl.id}/replace-and-delete`,
        { replacementMaterialId: newPearl.id }
      );
      expect(blockedCatalogRes.status).toBe(400);

      // Build catalog commission to "ready" -> still blocked (400)
      const buildCatalogRes = await postJson(
        `/api/commissions/${catalogComm.id}/build`,
        {}
      );
      expect(buildCatalogRes.status).toBe(200);
      const blockedReadyCatalogRes = await postJson(
        `/api/materials/${oldPearl.id}/replace-and-delete`,
        { replacementMaterialId: newPearl.id }
      );
      expect(blockedReadyCatalogRes.status).toBe(400);

      // Cancel ready catalog commission so we can test custom commission guards next
      const cancelCatalogRes = await postJson(
        `/api/commissions/${catalogComm.id}/cancel`,
        {}
      );
      expect(cancelCatalogRes.status).toBe(200);

      // Guard: active custom commission (pending and ready) -> 400 and no partial swap
      const customCommRes = await postJson("/api/commissions", {
        clientName: "Clienta Custom",
        kind: "custom",
        title: "Pieza custom guard",
        quantity: 1,
        unitPriceMicros: toCostMicros(15_000),
        materials: [
          {
            materialId: oldPearl.id,
            qtyMillis: toQtyMillis(2),
          },
        ],
      });
      expect(customCommRes.status).toBe(201);
      const customComm = (await customCommRes.json()) as {
        readonly id: string;
      };
      createdCommissionIds.push(customComm.id);

      const blockedCustomRes = await postJson(
        `/api/materials/${oldPearl.id}/replace-and-delete`,
        { replacementMaterialId: newPearl.id }
      );
      expect(blockedCustomRes.status).toBe(400);

      const buildCustomRes = await postJson(
        `/api/commissions/${customComm.id}/build`,
        {}
      );
      expect(buildCustomRes.status).toBe(200);
      const blockedReadyCustomRes = await postJson(
        `/api/materials/${oldPearl.id}/replace-and-delete`,
        { replacementMaterialId: newPearl.id }
      );
      expect(blockedReadyCustomRes.status).toBe(400);

      // Verify zero partial changes occurred across BOTH affected designs while blocked
      const wsBlockedRes = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      const wsBlocked = (await wsBlockedRes.json()) as {
        readonly materials: ReadonlyArray<{ readonly id: string }>;
        readonly designs: ReadonlyArray<{
          readonly design: { readonly id: string };
          readonly recipe: ReadonlyArray<{ readonly materialId: string }>;
        }>;
      };
      expect(
        wsBlocked.materials.some((m) => m.id === oldPearl.id)
      ).toBeTruthy();
      expect(
        wsBlocked.designs
          .find((d) => d.design.id === dSwap.design.id)
          ?.recipe.map((l) => l.materialId)
      ).toEqual([oldPearl.id]);
      expect(
        wsBlocked.designs
          .find((d) => d.design.id === dMerge.design.id)
          ?.recipe.map((l) => l.materialId)
      ).toEqual([oldPearl.id, newPearl.id]);

      const cancelCustomRes = await postJson(
        `/api/commissions/${customComm.id}/cancel`,
        {}
      );
      expect(cancelCustomRes.status).toBe(200);

      // Guard: same-unit replacement must reject designQuantities overrides (400)
      const sameUnitOverrideRes = await postJson(
        `/api/materials/${oldPearl.id}/replace-and-delete`,
        {
          replacementMaterialId: newPearl.id,
          designQuantities: [
            { designId: dSwap.design.id, qtyPerUnitMillis: toQtyMillis(9) },
          ],
        }
      );
      expect(sameUnitOverrideRes.status).toBe(400);

      // Guard: overlapping notes exceeding 500 chars reject cleanly without truncating (same-unit and diff-unit)
      const longOldNote = "a".repeat(300);
      const longNewNote = "b".repeat(300);
      const longChainNote = "c".repeat(300);
      await d1.batch([
        d1
          .prepare(
            "UPDATE recipe_lines SET notes = ? WHERE design_id = ? AND material_id = ?"
          )
          .bind(longOldNote, dMerge.design.id, oldPearl.id),
        d1
          .prepare(
            "UPDATE recipe_lines SET notes = ? WHERE design_id = ? AND material_id = ?"
          )
          .bind(longNewNote, dMerge.design.id, newPearl.id),
        d1
          .prepare(
            "INSERT INTO recipe_lines (design_id, material_id, qty_per_unit_millis, notes) VALUES (?, ?, ?, ?)"
          )
          .bind(dMerge.design.id, chainCm.id, toQtyMillis(5), longChainNote),
      ]);
      const overlongSameRes = await postJson(
        `/api/materials/${oldPearl.id}/replace-and-delete`,
        { replacementMaterialId: newPearl.id }
      );
      expect(overlongSameRes.status).toBe(400);
      const overlongDiffRes = await postJson(
        `/api/materials/${newPearl.id}/replace-and-delete`,
        {
          replacementMaterialId: chainCm.id,
          designQuantities: [
            { designId: dMerge.design.id, qtyPerUnitMillis: toQtyMillis(10) },
          ],
        }
      );
      expect(overlongDiffRes.status).toBe(400);
      // Restore original short notes on dMerge and verify overlong failure changed nothing
      const mergeRowCheck = await d1
        .prepare(
          "SELECT notes FROM recipe_lines WHERE design_id = ? AND material_id = ?"
        )
        .bind(dMerge.design.id, oldPearl.id)
        .first<{ readonly notes: string }>();
      expect(mergeRowCheck?.notes).toBe(longOldNote);
      await d1.batch([
        d1
          .prepare(
            "DELETE FROM recipe_lines WHERE design_id = ? AND material_id = ?"
          )
          .bind(dMerge.design.id, chainCm.id),
        d1
          .prepare(
            "UPDATE recipe_lines SET notes = ? WHERE design_id = ? AND material_id = ?"
          )
          .bind("Nota vieja merge", dMerge.design.id, oldPearl.id),
        d1
          .prepare(
            "UPDATE recipe_lines SET notes = ? WHERE design_id = ? AND material_id = ?"
          )
          .bind("Nota nueva", dMerge.design.id, newPearl.id),
      ]);

      // Now perform the same-unit replace and delete
      const replaceRes = await postJson(
        `/api/materials/${oldPearl.id}/replace-and-delete`,
        { replacementMaterialId: newPearl.id }
      );
      expect(replaceRes.status).toBe(200);
      expect(await replaceRes.json()).toEqual({
        deletedId: oldPearl.id,
        deletedName: "Replace Old Pearl",
        replacementMaterialId: newPearl.id,
        replacementMaterialName: "Replace New Pearl",
        replacedDesignCount: 2,
      });

      // Verify archived source cannot be replaced again (404) or used as target (400)
      const repeatSourceRes = await postJson(
        `/api/materials/${oldPearl.id}/replace-and-delete`,
        { replacementMaterialId: newPearl.id }
      );
      expect(repeatSourceRes.status).toBe(404);

      const archivedTargetRes = await postJson(
        `/api/materials/${newPearl.id}/replace-and-delete`,
        { replacementMaterialId: oldPearl.id }
      );
      expect(archivedTargetRes.status).toBe(400);

      // Verify workspace reflects swapped recipes, merged quantities, recalculated costs, and intact history
      const wsAfterRes = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      const wsAfter = (await wsAfterRes.json()) as {
        readonly materials: ReadonlyArray<{ readonly id: string }>;
        readonly designs: ReadonlyArray<{
          readonly design: { readonly id: string };
          readonly recipe: ReadonlyArray<{
            readonly materialId: string;
            readonly qtyPerUnitMillis: number;
            readonly notes: string;
          }>;
          readonly unitCostMicros: number;
          readonly canBuild: number;
        }>;
        readonly recentBuilds: ReadonlyArray<{
          readonly id: string;
          readonly totalCostMicros: number;
          readonly snapshots: ReadonlyArray<{
            readonly materialId: string;
            readonly qtyDeductedMillis: number;
            readonly unitCostMicros: number;
          }>;
        }>;
        readonly sales: ReadonlyArray<{
          readonly id: string;
          readonly totalRevenueMicros: number;
          readonly totalCostMicros: number;
        }>;
        readonly materialPurchasesMonthlyRollups: ReadonlyArray<{
          readonly monthKey: string;
          readonly totalCostMicros: number;
        }>;
      };
      expect(wsAfter.materials.some((m) => m.id === oldPearl.id)).toBeFalsy();
      expect(wsAfter.materialPurchasesMonthlyRollups).toEqual(
        wsBefore.materialPurchasesMonthlyRollups
      );
      expect(wsAfter.recentBuilds.find((b) => b.id === buildBody.id)).toEqual(
        buildBefore
      );
      expect(wsAfter.sales.find((s) => s.id === saleBody.id)).toEqual(
        saleBefore
      );

      const updatedSwap = wsAfter.designs.find(
        (d) => d.design.id === dSwap.design.id
      );
      expect(updatedSwap?.recipe).toEqual([
        {
          designId: dSwap.design.id,
          materialId: newPearl.id,
          qtyPerUnitMillis: toQtyMillis(10),
          notes: "Nota vieja",
        },
      ]);
      expect(updatedSwap?.unitCostMicros).toBe(toCostMicros(2500));
      expect(updatedSwap?.canBuild).toBe(4);

      const updatedMerge = wsAfter.designs.find(
        (d) => d.design.id === dMerge.design.id
      );
      expect(updatedMerge?.recipe).toEqual([
        {
          designId: dMerge.design.id,
          materialId: newPearl.id,
          qtyPerUnitMillis: toQtyMillis(14),
          notes: "Nota nueva · Nota vieja merge",
        },
      ]);
      expect(updatedMerge?.unitCostMicros).toBe(toCostMicros(3500));
      expect(updatedMerge?.canBuild).toBe(2);

      // 2. Different-unit swap (pcs -> cm): add chainCm to dSwap first to also test merge on unit change
      const putRecipeRes = await handler.handler(
        new Request(`${ORIGIN}/api/designs/${dSwap.design.id}/recipe`, {
          method: "PUT",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            lines: [
              {
                materialId: newPearl.id,
                qtyPerUnitMillis: toQtyMillis(10),
                notes: "Pearl note",
              },
              {
                materialId: chainCm.id,
                qtyPerUnitMillis: toQtyMillis(20),
                notes: "Chain note",
              },
            ],
          }),
        })
      );
      expect(putRecipeRes.status).toBe(200);

      // Missing designQuantities -> 400
      const diffMissingRes = await postJson(
        `/api/materials/${newPearl.id}/replace-and-delete`,
        { replacementMaterialId: chainCm.id }
      );
      expect(diffMissingRes.status).toBe(400);

      // Incomplete designQuantities -> 400
      const diffIncompleteRes = await postJson(
        `/api/materials/${newPearl.id}/replace-and-delete`,
        {
          replacementMaterialId: chainCm.id,
          designQuantities: [
            { designId: dSwap.design.id, qtyPerUnitMillis: toQtyMillis(15) },
          ],
        }
      );
      expect(diffIncompleteRes.status).toBe(400);

      // Invalid non-positive qty -> 400
      const diffInvalidRes = await postJson(
        `/api/materials/${newPearl.id}/replace-and-delete`,
        {
          replacementMaterialId: chainCm.id,
          designQuantities: [
            { designId: dSwap.design.id, qtyPerUnitMillis: 0 },
            { designId: dMerge.design.id, qtyPerUnitMillis: toQtyMillis(30) },
          ],
        }
      );
      expect(diffInvalidRes.status).toBe(400);

      // Complete valid quantities -> 200 (merges into chainCm on dSwap: 20 + 15 = 35 cm)
      const diffOkRes = await postJson(
        `/api/materials/${newPearl.id}/replace-and-delete`,
        {
          replacementMaterialId: chainCm.id,
          designQuantities: [
            { designId: dSwap.design.id, qtyPerUnitMillis: toQtyMillis(15) },
            { designId: dMerge.design.id, qtyPerUnitMillis: toQtyMillis(30) },
          ],
        }
      );
      expect(diffOkRes.status).toBe(200);

      const wsDiffRes = await handler.handler(
        new Request(`${ORIGIN}/api/workspace`)
      );
      const wsDiff = (await wsDiffRes.json()) as {
        readonly materials: ReadonlyArray<{ readonly id: string }>;
        readonly designs: ReadonlyArray<{
          readonly design: { readonly id: string };
          readonly recipe: ReadonlyArray<{
            readonly materialId: string;
            readonly qtyPerUnitMillis: number;
            readonly notes: string;
          }>;
          readonly unitCostMicros: number;
        }>;
      };
      expect(wsDiff.materials.some((m) => m.id === newPearl.id)).toBeFalsy();
      expect(
        wsDiff.designs.find((d) => d.design.id === dSwap.design.id)?.recipe
      ).toEqual([
        {
          designId: dSwap.design.id,
          materialId: chainCm.id,
          qtyPerUnitMillis: toQtyMillis(35),
          notes: "Chain note · Pearl note",
        },
      ]);
      expect(
        wsDiff.designs.find((d) => d.design.id === dMerge.design.id)?.recipe
      ).toEqual([
        {
          designId: dMerge.design.id,
          materialId: chainCm.id,
          qtyPerUnitMillis: toQtyMillis(30),
          notes: "Nota nueva · Nota vieja merge",
        },
      ]);
    } finally {
      const cleanupStmts = [
        ...createdSaleIds.map((sid) =>
          d1.prepare("DELETE FROM design_sales WHERE id = ?").bind(sid)
        ),
        ...createdCommissionIds.map((cid) =>
          d1
            .prepare("DELETE FROM commission_materials WHERE commission_id = ?")
            .bind(cid)
        ),
        ...createdCommissionIds.map((cid) =>
          d1.prepare("DELETE FROM commissions WHERE id = ?").bind(cid)
        ),
        ...createdBuildIds.map((bid) =>
          d1
            .prepare("DELETE FROM build_material_snapshots WHERE build_id = ?")
            .bind(bid)
        ),
        ...createdBuildIds.map((bid) =>
          d1.prepare("DELETE FROM builds WHERE id = ?").bind(bid)
        ),
        ...createdDesignIds.map((did) =>
          d1.prepare("DELETE FROM recipe_lines WHERE design_id = ?").bind(did)
        ),
        ...createdDesignIds.map((did) =>
          d1.prepare("DELETE FROM designs WHERE id = ?").bind(did)
        ),
        ...createdMaterialIds.map((mid) =>
          d1
            .prepare("DELETE FROM material_price_history WHERE material_id = ?")
            .bind(mid)
        ),
        ...createdMaterialIds.map((mid) =>
          d1
            .prepare("DELETE FROM stock_movements WHERE material_id = ?")
            .bind(mid)
        ),
        ...createdMaterialIds.map((mid) =>
          d1.prepare("DELETE FROM materials WHERE id = ?").bind(mid)
        ),
      ];
      if (cleanupStmts.length > 0) {
        await d1.batch(cleanupStmts);
      }
      await handler.dispose();
    }
  });

  it("rejects concurrent design archival, delayed saveRecipe, and delayed createDesign across material replacement", async () => {
    let pendingBatchGate: {
      readonly matchSql: string;
      readonly hit: Deferred.Deferred<boolean>;
      readonly release: Deferred.Deferred<boolean>;
    } | null = null;
    const interceptableD1 = new Proxy(d1, {
      get(target, prop, receiver) {
        if (prop === "batch") {
          return async <T = unknown>(
            statements: ReadonlyArray<D1PreparedStatement>
          ) => {
            const firstSql =
              statements.length > 0
                ? ((
                    statements[0] as unknown as {
                      readonly statement?: string;
                    }
                  ).statement ?? "")
                : "";
            if (
              pendingBatchGate !== null &&
              firstSql.includes(pendingBatchGate.matchSql)
            ) {
              const gate = pendingBatchGate;
              pendingBatchGate = null;
              Effect.runSync(Deferred.succeed(gate.hit, true));
              await Effect.runPromise(Deferred.await(gate.release));
            }
            return await target.batch<T>([...statements]);
          };
        }
        const value: unknown = Reflect.get(target, prop, receiver);
        if (typeof value === "function") {
          const bound: unknown = value.bind(target);
          return bound;
        }
        return value;
      },
    });

    const layer = makeServerRouterLayer({
      document: (rendered) =>
        `<!doctype html><html><head>${rendered.head}</head><body><div id="app">${rendered.html}</div></body></html>`,
    }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          AppConfig.testLayer(),
          Db.fromD1(interceptableD1),
          Auth.testLayer()
        )
      )
    );
    const handler = HttpRouter.toWebHandler(layer, { disableLogger: true });
    await handler.ready();

    const materialIds: Array<string> = [];
    const designIds: Array<string> = [];

    const postJson = async (urlPath: string, body: unknown) =>
      await handler.handler(
        new Request(`${ORIGIN}${urlPath}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify(body),
        })
      );

    const pauseNextBatch = (matchSql: string) => {
      const hit = Deferred.makeUnsafe<boolean>();
      const release = Deferred.makeUnsafe<boolean>();
      pendingBatchGate = { matchSql, hit, release };
      return {
        waitUntilPaused: async () => {
          await Effect.runPromise(Deferred.await(hit));
        },
        release: () => {
          Effect.runSync(Deferred.succeed(release, true));
        },
      };
    };

    try {
      const matARes = await postJson("/api/materials", {
        name: "Race Mat A",
        category: "pearl",
        supplierName: "Once Race",
        unit: "pcs",
        stockQtyMillis: toQtyMillis(20),
        lowStockThresholdMillis: 0,
        currentUnitCostMicros: toCostMicros(100),
      });
      const matA = (await matARes.json()) as { readonly id: string };
      const matBRes = await postJson("/api/materials", {
        name: "Race Mat B",
        category: "pearl",
        supplierName: "Once Race",
        unit: "pcs",
        stockQtyMillis: toQtyMillis(20),
        lowStockThresholdMillis: 0,
        currentUnitCostMicros: toCostMicros(150),
      });
      const matB = (await matBRes.json()) as { readonly id: string };
      materialIds.push(matA.id, matB.id);

      const design1Res = await postJson("/api/designs", {
        name: "Race Design 1",
        category: "ring",
        retailPriceMicros: toCostMicros(5000),
        recipe: [
          {
            materialId: matA.id,
            qtyPerUnitMillis: toQtyMillis(2),
            notes: "keep me",
          },
        ],
      });
      const design1 = (await design1Res.json()) as {
        readonly design: { readonly id: string };
      };
      designIds.push(design1.design.id);

      // 1. Design archived between referencingDesigns pre-read and replace-and-delete batch -> 400 and line preserved
      const gateArchive = pauseNextBatch("UPDATE materials");
      const replaceWhileArchived = postJson(
        `/api/materials/${matA.id}/replace-and-delete`,
        { replacementMaterialId: matB.id }
      );
      await gateArchive.waitUntilPaused();

      const archiveRes = await d1
        .prepare("UPDATE designs SET archived_at = ? WHERE id = ?")
        .bind("2026-12-29T20:00:00.000Z", design1.design.id)
        .run();
      expect(archiveRes.success).toBeTruthy();

      gateArchive.release();
      const replaceArchResult = await replaceWhileArchived;
      expect(replaceArchResult.status).toBe(400);

      const preservedLine = await d1
        .prepare(
          "SELECT material_id, qty_per_unit_millis, notes FROM recipe_lines WHERE design_id = ?"
        )
        .bind(design1.design.id)
        .first<{
          readonly material_id: string;
          readonly qty_per_unit_millis: number;
          readonly notes: string;
        }>();
      expect(preservedLine).toEqual({
        material_id: matA.id,
        qty_per_unit_millis: toQtyMillis(2),
        notes: "keep me",
      });

      // Restore design1 to active for the next two interleavings
      await d1
        .prepare("UPDATE designs SET archived_at = NULL WHERE id = ?")
        .bind(design1.design.id)
        .run();

      // 2. Delayed saveRecipe paused after validation while replace-and-delete completes -> fails 400, keeps matB
      const gateSave = pauseNextBatch("DELETE FROM recipe_lines");
      const delayedSavePromise = handler.handler(
        new Request(`${ORIGIN}/api/designs/${design1.design.id}/recipe`, {
          method: "PUT",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            lines: [
              {
                materialId: matA.id,
                qtyPerUnitMillis: toQtyMillis(5),
                notes: "stale save",
              },
            ],
          }),
        })
      );
      await gateSave.waitUntilPaused();

      const matCRes = await postJson("/api/materials", {
        name: "Race Mat C",
        category: "pearl",
        supplierName: "Once Race",
        unit: "pcs",
        stockQtyMillis: toQtyMillis(20),
        lowStockThresholdMillis: 0,
        currentUnitCostMicros: toCostMicros(120),
      });
      const matC = (await matCRes.json()) as { readonly id: string };
      materialIds.push(matC.id);

      // 3. Also queue delayed createDesign referencing matA before replacing matA -> matB
      const gateCreate = pauseNextBatch("INSERT INTO designs");
      const delayedCreatePromise = postJson("/api/designs", {
        name: "Race Delayed Created",
        category: "ring",
        retailPriceMicros: toCostMicros(6000),
        recipe: [
          {
            materialId: matA.id,
            qtyPerUnitMillis: toQtyMillis(1),
            notes: "stale create",
          },
        ],
      });
      await gateCreate.waitUntilPaused();

      // Complete replace-and-delete of matA -> matB while both saveRecipe and createDesign are paused
      const winReplaceRes = await postJson(
        `/api/materials/${matA.id}/replace-and-delete`,
        { replacementMaterialId: matB.id }
      );
      expect(winReplaceRes.status).toBe(200);

      gateSave.release();
      gateCreate.release();

      const delayedSaveRes = await delayedSavePromise;
      const delayedCreateRes = await delayedCreatePromise;
      expect(delayedSaveRes.status).toBe(400);
      expect(delayedCreateRes.status).toBe(400);

      const finalLine = await d1
        .prepare(
          "SELECT material_id, qty_per_unit_millis FROM recipe_lines WHERE design_id = ?"
        )
        .bind(design1.design.id)
        .first<{
          readonly material_id: string;
          readonly qty_per_unit_millis: number;
        }>();
      expect(finalLine).toEqual({
        material_id: matB.id,
        qty_per_unit_millis: toQtyMillis(2),
      });

      const createdRow = await d1
        .prepare("SELECT id FROM designs WHERE name = ?")
        .bind("Race Delayed Created")
        .first<{ readonly id: string }>();
      expect(createdRow).toBeNull();
    } finally {
      const cleanup = [
        ...designIds.map((did) =>
          d1.prepare("DELETE FROM recipe_lines WHERE design_id = ?").bind(did)
        ),
        ...designIds.map((did) =>
          d1.prepare("DELETE FROM designs WHERE id = ?").bind(did)
        ),
        ...materialIds.map((mid) =>
          d1
            .prepare("DELETE FROM stock_movements WHERE material_id = ?")
            .bind(mid)
        ),
        ...materialIds.map((mid) =>
          d1.prepare("DELETE FROM materials WHERE id = ?").bind(mid)
        ),
      ];
      if (cleanup.length > 0) {
        await d1.batch(cleanup);
      }
      await handler.dispose();
    }
  });

  it("returns Spanish validation errors and writes Spanish stock movement notes", async () => {
    const layer = makeServerRouterLayer({
      document: (rendered) =>
        `<!doctype html><html><head>${rendered.head}</head><body><div id="app">${rendered.html}</div></body></html>`,
    }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(AppConfig.testLayer(), Db.fromD1(d1), Auth.testLayer())
      )
    );
    const handler = HttpRouter.toWebHandler(layer, { disableLogger: true });
    await handler.ready();
    const matIds: Array<string> = [];
    const designIds: Array<string> = [];
    const buildIds: Array<string> = [];
    try {
      const post = async (urlPath: string, body: unknown) =>
        await handler.handler(
          new Request(`${ORIGIN}${urlPath}`, {
            method: "POST",
            headers: { "content-type": "application/json", origin: ORIGIN },
            body: JSON.stringify(body),
          })
        );

      // Required & max-length errors in Spanish
      const missingNameRes = await post("/api/materials", {
        name: "   ",
        category: "pearl",
        supplierName: "Once",
        unit: "pcs",
        stockQtyMillis: toQtyMillis(10),
        lowStockThresholdMillis: 0,
        currentUnitCostMicros: toCostMicros(100),
      });
      expect(missingNameRes.status).toBe(400);
      const missingNameBody = (await missingNameRes.json()) as {
        readonly message?: string;
      };
      expect(missingNameBody.message).toBe(
        "Completá «Nombre del insumo» antes de guardar."
      );

      const longNotesRes = await post("/api/materials", {
        name: "Perla Larga",
        category: "pearl",
        supplierName: "Once",
        unit: "pcs",
        stockQtyMillis: toQtyMillis(10),
        lowStockThresholdMillis: 0,
        currentUnitCostMicros: toCostMicros(100),
        notes: "x".repeat(501),
      });
      expect(longNotesRes.status).toBe(400);
      const longNotesBody = (await longNotesRes.json()) as {
        readonly message?: string;
      };
      expect(longNotesBody.message).toBe(
        "«Notas» no puede superar los 500 caracteres."
      );

      // Initial movement note is empty (no "Opening stock"), void build note is in Spanish
      const matRes = await post("/api/materials", {
        name: "Perla Copy Test",
        category: "pearl",
        supplierName: "Once",
        unit: "pcs",
        stockQtyMillis: toQtyMillis(10),
        lowStockThresholdMillis: 0,
        currentUnitCostMicros: toCostMicros(100),
      });
      expect(matRes.status).toBe(201);
      const mat = (await matRes.json()) as { readonly id: string };
      matIds.push(mat.id);

      const dupRecipeRes = await post("/api/designs", {
        name: "Collar Dup Test",
        category: "necklace",
        retailPriceMicros: null,
        recipe: [
          { materialId: mat.id, qtyPerUnitMillis: toQtyMillis(1) },
          { materialId: mat.id, qtyPerUnitMillis: toQtyMillis(2) },
        ],
      });
      expect(dupRecipeRes.status).toBe(400);
      const dupRecipeBody = (await dupRecipeRes.json()) as {
        readonly message?: string;
      };
      expect(dupRecipeBody.message).toContain("repetido");

      const designRes = await post("/api/designs", {
        name: "Collar Copy Test",
        category: "necklace",
        retailPriceMicros: null,
        recipe: [{ materialId: mat.id, qtyPerUnitMillis: toQtyMillis(2) }],
      });
      expect(designRes.status).toBe(201);
      const design = (await designRes.json()) as {
        readonly design: { readonly id: string };
      };
      designIds.push(design.design.id);

      const buildRes = await post("/api/builds", {
        designId: design.design.id,
        quantityBuilt: 1,
      });
      expect(buildRes.status).toBe(201);
      const build = (await buildRes.json()) as { readonly id: string };
      buildIds.push(build.id);

      const voidRes = await post(`/api/builds/${build.id}/void`, {});
      expect(voidRes.status).toBe(200);

      const historyRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${mat.id}/history`)
      );
      expect(historyRes.status).toBe(200);
      const history = (await historyRes.json()) as {
        readonly movements: ReadonlyArray<{
          readonly kind: string;
          readonly notes: string;
        }>;
      };
      const initialMove = history.movements.find((m) => m.kind === "initial");
      const voidMove = history.movements.find((m) => m.kind === "build_void");
      expect(initialMove?.notes).toBe("");
      expect(voidMove?.notes).toBe("Armado deshecho: Collar Copy Test");
    } finally {
      const cleanup = [
        ...buildIds.map((bid) =>
          d1
            .prepare("DELETE FROM build_material_snapshots WHERE build_id = ?")
            .bind(bid)
        ),
        ...buildIds.map((bid) =>
          d1.prepare("DELETE FROM builds WHERE id = ?").bind(bid)
        ),
        ...designIds.map((did) =>
          d1.prepare("DELETE FROM recipe_lines WHERE design_id = ?").bind(did)
        ),
        ...designIds.map((did) =>
          d1.prepare("DELETE FROM designs WHERE id = ?").bind(did)
        ),
        ...matIds.map((mid) =>
          d1
            .prepare("DELETE FROM stock_movements WHERE material_id = ?")
            .bind(mid)
        ),
        ...matIds.map((mid) =>
          d1.prepare("DELETE FROM materials WHERE id = ?").bind(mid)
        ),
      ];
      if (cleanup.length > 0) await d1.batch(cleanup);
      await handler.dispose();
    }
  });

  it("sanitizes raw D1 and network failures across photo, workspace, and server-layer boundaries", async () => {
    const failingPrepared = {
      bind: () => failingPrepared,
      all: async () =>
        await Promise.reject(
          new Error(
            "Failed to execute statement: D1_ERROR: no such table: design_photos: SQLITE_ERROR"
          )
        ),
      first: async () =>
        await Promise.reject(
          new Error(
            "Failed to execute statement: D1_ERROR: no such table: design_photos: SQLITE_ERROR"
          )
        ),
      run: async () =>
        await Promise.reject(new Error("Network connection lost.")),
      raw: async () =>
        await Promise.reject(new Error("Network connection lost.")),
    };
    const failingD1 = {
      prepare: () => failingPrepared,
      batch: async () =>
        await Promise.reject(
          new Error(
            "Failed to execute batch: D1_ERROR: no such table: design_photos: SQLITE_ERROR"
          )
        ),
      exec: async () =>
        await Promise.reject(new Error("Network connection lost.")),
      dump: async () => await Promise.resolve(new ArrayBuffer(0)),
      withSession: () => failingD1,
    } as unknown as D1Database;

    const routerLayer = makeServerRouterLayer({
      document: (rendered) =>
        `<!doctype html><html><body>${rendered.html}</body></html>`,
    }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          AppConfig.testLayer(),
          Db.fromD1(failingD1),
          Auth.testLayer()
        )
      )
    );
    const handler = HttpRouter.toWebHandler(routerLayer, {
      disableLogger: true,
    });
    await handler.ready();
    const origError = console.error;
    console.error = () => {
      /* silence expected DbQueryError log */
    };
    try {
      const reqs = [
        new Request(`${ORIGIN}/api/design-photos/pho-1`),
        new Request(`${ORIGIN}/api/designs/des-1/photos`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            photos: [
              {
                mimeType: "image/jpeg",
                dataBase64: "data:image/jpeg;base64,AQID",
              },
            ],
          }),
        }),
        new Request(`${ORIGIN}/api/designs/des-1/photos/pho-1`, {
          method: "DELETE",
          headers: { origin: ORIGIN },
        }),
        new Request(`${ORIGIN}/api/workspace`),
      ];
      const expectedByIndex: ReadonlyArray<readonly [number, string]> = [
        [503, COPY_ERRORS.photoLoadFailed],
        [500, COPY_ERRORS.serverError],
        [500, COPY_ERRORS.serverError],
        [500, COPY_ERRORS.serverError],
      ];
      const results = await Promise.all(
        reqs.map(async (req) => {
          const res = await handler.handler(req);
          const text = await res.text();
          return { status: res.status, text };
        })
      );
      for (const [idx, result] of results.entries()) {
        const [expectedStatus, expectedCopy] = expectedByIndex[idx] ?? [
          500,
          COPY_ERRORS.serverError,
        ];
        expect(result.status).toBe(expectedStatus);
        expect(result.text).toContain(expectedCopy);
        expect(result.text).not.toContain("design_photos");
        expect(result.text).not.toContain("D1_ERROR");
        expect(result.text).not.toContain("SQLITE_ERROR");
        expect(result.text).not.toContain("Network connection lost.");
        expect(result.text).not.toContain("Failed to execute");
      }

      const serverErr = await Effect.runPromise(
        Effect.gen(function* () {
          const client = yield* ClaspClient;
          return yield* client.loadWorkspace.pipe(Effect.flip);
        }).pipe(
          Effect.provide(
            ClaspClientServerLayer.pipe(Layer.provide(Db.fromD1(failingD1)))
          )
        )
      );
      expect(serverErr.message).toBe(COPY_ERRORS.serverError);
    } finally {
      console.error = origError;
      await handler.dispose();
    }
  });

  it("persists browser-prepared material photos through POST/PATCH/GET and still rejects double-prefixed payloads", async () => {
    const routerLayer = makeServerRouterLayer({
      document: (rendered) =>
        `<!doctype html><html><body>${rendered.html}</body></html>`,
    }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(AppConfig.testLayer(), Db.fromD1(d1), Auth.testLayer())
      )
    );
    const handler = HttpRouter.toWebHandler(routerLayer, {
      disableLogger: true,
    });
    await handler.ready();
    try {
      const pngBytes = decodeBase64Bytes(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
      );
      const webpBytes = decodeBase64Bytes(
        "UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA="
      );
      const pngFile = new File([pngBytes], "perla.png", {
        type: "image/png",
      });
      const webpFile = new File([webpBytes], "cierre.webp", {
        type: "image/webp",
      });
      const preparedPng = await Effect.runPromise(
        Effect.gen(function* () {
          const client = yield* ClaspClient;
          return yield* client.preparePhotoFile(pngFile);
        }).pipe(Effect.provide(ClaspClient.browserLayer))
      );
      const preparedWebp = await Effect.runPromise(
        Effect.gen(function* () {
          const client = yield* ClaspClient;
          return yield* client.preparePhotoFile(webpFile);
        }).pipe(Effect.provide(ClaspClient.browserLayer))
      );

      const createRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Perla navegador",
            category: "pearl",
            supplierName: "Once Perlas",
            unit: "pcs",
            stockQtyMillis: toQtyMillis(10),
            currentUnitCostMicros: toCostMicros(100),
            photo: {
              mimeType: preparedPng.mimeType,
              dataBase64: normalizePhotoDataUrl(
                preparedPng.mimeType,
                preparedPng.dataUrl
              ),
            },
          }),
        })
      );
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as {
        readonly id: string;
        readonly photoUrl: string | null;
      };
      expect(created.photoUrl).toMatch(/^\/api\/material-photos\/mph-/u);

      const createdPhotoRes = await handler.handler(
        new Request(`${ORIGIN}${created.photoUrl}`)
      );
      expect(createdPhotoRes.status).toBe(200);
      expect(createdPhotoRes.headers.get("content-type")).toBe("image/png");
      expect([...new Uint8Array(await createdPhotoRes.arrayBuffer())]).toEqual([
        ...pngBytes,
      ]);

      const patchRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials/${created.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            photo: {
              mimeType: preparedWebp.mimeType,
              dataBase64: normalizePhotoDataUrl(
                preparedWebp.mimeType,
                preparedWebp.dataUrl
              ),
            },
          }),
        })
      );
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()) as {
        readonly photoUrl: string | null;
      };
      expect(patched.photoUrl).toMatch(/^\/api\/material-photos\/mph-/u);
      expect(patched.photoUrl).not.toBe(created.photoUrl);

      const patchedPhotoRes = await handler.handler(
        new Request(`${ORIGIN}${patched.photoUrl}`)
      );
      expect(patchedPhotoRes.status).toBe(200);
      expect(patchedPhotoRes.headers.get("content-type")).toBe("image/webp");
      expect([...new Uint8Array(await patchedPhotoRes.arrayBuffer())]).toEqual([
        ...webpBytes,
      ]);

      const doublePrefixedRes = await handler.handler(
        new Request(`${ORIGIN}/api/materials`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            name: "Perla doble prefijo",
            category: "pearl",
            supplierName: "Once Perlas",
            unit: "pcs",
            stockQtyMillis: toQtyMillis(5),
            currentUnitCostMicros: toCostMicros(100),
            photo: {
              mimeType: "image/png",
              dataBase64: "data:image/png;base64,data:image/png;base64,AQID",
            },
          }),
        })
      );
      expect(doublePrefixedRes.status).toBe(400);
      expect(await doublePrefixedRes.text()).toContain(
        "La foto elegida está dañada o vacía."
      );
    } finally {
      await handler.dispose();
    }
  });
});
