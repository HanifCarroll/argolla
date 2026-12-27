import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { D1Store, type BindingContext } from "@anomaly/tear-cloudflare";
import { choice, expect, host, test, type Choice } from "@anomaly/tear/mbt";
import type { D1Database } from "@cloudflare/workers-types";
import { Layer } from "effect";
import { HttpRouter } from "effect/http";

import { makeServerRouterLayer } from "../../src/server/router.ts";
import { AppConfig } from "../../src/services/AppConfig.ts";
import { Auth } from "../../src/services/Auth.ts";
import { Db } from "../../src/services/Db.ts";

type InventoryAction =
  | {
      readonly kind: "purchase";
      readonly qtyUnits: number;
      readonly totalCents: number;
    }
  | { readonly kind: "adjust"; readonly deltaUnits: number }
  | { readonly kind: "build"; readonly qty: number }
  | { readonly kind: "voidLast" }
  | { readonly kind: "adjustFinishedStock"; readonly deltaQty: number }
  | {
      readonly kind: "sell";
      readonly qty: number;
      readonly channel: "direct" | "wholesale";
    }
  | { readonly kind: "voidLastSale" }
  | { readonly kind: "forecast" };

interface MaterialSnap {
  readonly id: string;
  readonly stock_qty_millis: number;
}

interface MovementSumSnap {
  readonly material_id: string;
  readonly net_millis: number;
}

interface BuildSnap {
  readonly id: string;
  readonly status: string;
  readonly quantity_built: number;
}

interface InventorySnapshot {
  readonly materials: ReadonlyArray<MaterialSnap>;
  readonly movementSums: ReadonlyArray<MovementSumSnap>;
  readonly builds: ReadonlyArray<BuildSnap>;
  readonly finishedStockQty: number;
  readonly expectedFinishedStockQty: number;
  readonly activeSalesCount: number;
  readonly forecastCanBuild: number | null;
}

interface InventoryState {
  pearlId: string;
  claspId: string;
  designId: string;
  pearlQtyPerUnitMillis: number;
  claspQtyPerUnitMillis: number;
  activeBuildIds: Array<string>;
  voidedBuildIds: Array<string>;
}

const ORIGIN = "https://warehouse.hanifcarroll.com";

const createAppHandler = (d1: D1Database) => {
  const layer = makeServerRouterLayer({
    document: (rendered) =>
      `<!doctype html><html><head>${rendered.head}</head><body><div id="app">${rendered.html}</div></body></html>`,
  }).pipe(
    Layer.provideMerge(
      Layer.mergeAll(AppConfig.testLayer(), Db.fromD1(d1), Auth.testLayer())
    )
  );
  return HttpRouter.toWebHandler(layer, { disableLogger: true });
};

interface InventoryHost {
  readonly dir: string;
  readonly store: D1Store;
  readonly handler: ReturnType<typeof createAppHandler>;
  pearlId: string;
  claspId: string;
  designId: string;
}

const applyMigrations = async (d1: D1Database): Promise<void> => {
  const migrationsDir = fileURLToPath(
    new URL("../../migrations", import.meta.url)
  );
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .toSorted();
  const lines = files.flatMap((file) => {
    const sql = readFileSync(path.join(migrationsDir, file), "utf-8");
    return sql
      .split(";")
      .map((s) => s.replaceAll(/\s+/gu, " ").trim())
      .filter((s) => s.length > 0)
      .map((s) => `${s};`);
  });
  await d1.exec(lines.join("\n"));
};

const jsonPost = async (
  handler: ReturnType<typeof createAppHandler>,
  urlPath: string,
  body: unknown
): Promise<{ readonly status: number; readonly json: unknown }> => {
  const res = await handler.handler(
    new Request(`${ORIGIN}${urlPath}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify(body),
    })
  );
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
};

const inventoryHost = host<
  InventoryHost,
  InventoryAction,
  unknown,
  InventorySnapshot
>({
  open: async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tear-warehouse-"));
    const store = new D1Store("DB", path.join(dir, "db.sqlite"));
    const ctx: BindingContext = {
      node: "web",
      nowNs: () => 0n,
      io: async (_label, fn) => await fn(),
      choose: () => 0,
    };
    const d1 = store.database(ctx) as unknown as D1Database;
    await applyMigrations(d1);

    const handler = createAppHandler(d1);
    await handler.ready();

    const pearlRes = await jsonPost(handler, "/api/materials", {
      name: "Tear Pearl",
      category: "pearl",
      supplierName: "Once Beads",
      supplierCode: "TP-01",
      unit: "pcs",
      stockQtyMillis: 40_000,
      lowStockThresholdMillis: 10_000,
      currentUnitCostMicros: 1000,
    });
    const pearl = pearlRes.json as { readonly id: string };

    const claspRes = await jsonPost(handler, "/api/materials", {
      name: "Tear Clasp",
      category: "clasp",
      supplierName: "Libertad",
      supplierCode: "TC-01",
      unit: "pcs",
      stockQtyMillis: 10_000,
      lowStockThresholdMillis: 2000,
      currentUnitCostMicros: 5000,
    });
    const clasp = claspRes.json as { readonly id: string };

    const designRes = await jsonPost(handler, "/api/designs", {
      name: "Tear Bracelet",
      category: "bracelet",
      retailPriceMicros: 200_000,
      recipe: [
        { materialId: pearl.id, qtyPerUnitMillis: 10_000 },
        { materialId: clasp.id, qtyPerUnitMillis: 1000 },
      ],
    });
    const designWrap = designRes.json as {
      readonly design: { readonly id: string };
    };

    return {
      dir,
      store,
      handler,
      pearlId: pearl.id,
      claspId: clasp.id,
      designId: designWrap.design.id,
    };
  },

  act: async (app, action) => {
    if (action.kind === "purchase") {
      const pRes = await jsonPost(
        app.handler,
        `/api/materials/${app.pearlId}/purchases`,
        {
          quantityMillis: action.qtyUnits * 1000,
          totalCostMicros: action.totalCents * 100,
        }
      );
      const cRes = await jsonPost(
        app.handler,
        `/api/materials/${app.claspId}/purchases`,
        {
          quantityMillis: 2000,
          totalCostMicros: 10_000,
        }
      );
      return { status: pRes.status, claspStatus: cRes.status };
    }

    if (action.kind === "adjust") {
      const res = await jsonPost(
        app.handler,
        `/api/materials/${app.pearlId}/adjustments`,
        {
          deltaQtyMillis: action.deltaUnits * 1000,
          notes: "Tear stock count",
        }
      );
      return { status: res.status };
    }

    if (action.kind === "build") {
      const res = await jsonPost(app.handler, "/api/builds", {
        designId: app.designId,
        quantityBuilt: action.qty,
      });
      const data = res.json as { readonly id?: string } | null;
      return { status: res.status, buildId: data?.id ?? null };
    }

    if (action.kind === "voidLast") {
      const active = app.store.query<{ readonly id: string }>(
        "SELECT id FROM builds WHERE status = 'active' ORDER BY built_at DESC, id DESC LIMIT 1"
      );
      const targetId = active[0]?.id ?? "missing-build";
      const res = await app.handler.handler(
        new Request(`${ORIGIN}/api/builds/${targetId}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      return { status: res.status, buildId: targetId };
    }

    if (action.kind === "adjustFinishedStock") {
      const res = await jsonPost(
        app.handler,
        `/api/designs/${app.designId}/finished-stock`,
        {
          deltaQty: action.deltaQty,
          notes: "Tear finished stock count",
        }
      );
      return { status: res.status };
    }

    if (action.kind === "sell") {
      const res = await jsonPost(app.handler, "/api/sales", {
        designId: app.designId,
        quantitySold: action.qty,
        channel: action.channel,
        unitPriceMicros: action.channel === "direct" ? 200_000 : 140_000,
        notes: "Tear sale",
      });
      return { status: res.status };
    }

    if (action.kind === "voidLastSale") {
      const active = app.store.query<{ readonly id: string }>(
        "SELECT id FROM design_sales WHERE status = 'active' ORDER BY sold_at DESC, id DESC LIMIT 1"
      );
      const targetId = active[0]?.id ?? "missing-sale";
      const res = await app.handler.handler(
        new Request(`${ORIGIN}/api/sales/${targetId}/void`, {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      return { status: res.status };
    }

    const fRes = await app.handler.handler(
      new Request(`${ORIGIN}/api/forecast`)
    );
    const fBody = (await fRes.json()) as {
      readonly forecasts?: ReadonlyArray<{ readonly canBuild: number }>;
    };
    return {
      status: fRes.status,
      canBuild: fBody.forecasts?.[0]?.canBuild ?? null,
    };
  },

  observe: (app) => {
    const materials = app.store.query<MaterialSnap>(
      "SELECT id, stock_qty_millis FROM materials ORDER BY id ASC"
    );
    const movementSums = app.store.query<MovementSumSnap>(
      "SELECT material_id, COALESCE(SUM(delta_qty_millis), 0) AS net_millis FROM stock_movements GROUP BY material_id ORDER BY material_id ASC"
    );
    const builds = app.store.query<BuildSnap>(
      "SELECT id, status, quantity_built FROM builds ORDER BY built_at ASC, id ASC"
    );

    const pearl = materials.find((m) => m.id === app.pearlId);
    const clasp = materials.find((m) => m.id === app.claspId);
    const forecastCanBuild =
      pearl && clasp
        ? Math.min(
            Math.floor(pearl.stock_qty_millis / 10_000),
            Math.floor(clasp.stock_qty_millis / 1000)
          )
        : null;

    const designRows = app.store.query<{ readonly finished_stock_qty: number }>(
      "SELECT finished_stock_qty FROM designs WHERE id = ? LIMIT 1",
      [app.designId]
    );
    const activeBuildSumRows = app.store.query<{ readonly total: number }>(
      "SELECT COALESCE(SUM(finished_stock_added), 0) AS total FROM builds WHERE design_id = ? AND status = 'active'",
      [app.designId]
    );
    const manualAdjSumRows = app.store.query<{ readonly total: number }>(
      "SELECT COALESCE(SUM(delta_qty), 0) AS total FROM finished_stock_adjustments WHERE design_id = ? AND kind = 'manual'",
      [app.designId]
    );
    const activeSalesSumRows = app.store.query<{
      readonly total: number;
      readonly cnt: number;
    }>(
      "SELECT COALESCE(SUM(quantity_sold), 0) AS total, COUNT(*) AS cnt FROM design_sales WHERE design_id = ? AND status = 'active'",
      [app.designId]
    );
    const finishedStockQty = designRows[0]?.finished_stock_qty ?? -1;
    const activeBuilt = activeBuildSumRows[0]?.total ?? 0;
    const manualAdj = manualAdjSumRows[0]?.total ?? 0;
    const activeSold = activeSalesSumRows[0]?.total ?? 0;
    const activeSalesCount = activeSalesSumRows[0]?.cnt ?? 0;
    const expectedFinishedStockQty = activeBuilt + manualAdj - activeSold;

    return {
      materials,
      movementSums,
      builds,
      finishedStockQty,
      expectedFinishedStockQty,
      activeSalesCount,
      forecastCanBuild,
    };
  },

  close: async (app) => {
    await app.handler.dispose();
    app.store.close();
    rmSync(app.dir, { recursive: true, force: true });
  },
});

export default test<
  InventoryAction,
  InventoryState,
  { inventory: typeof inventoryHost }
>({
  id: "warehouse-inventory-d1",
  maxSteps: 14,
  concurrency: 2,
  hosts: { inventory: inventoryHost },
  state: () => ({
    pearlId: "",
    claspId: "",
    designId: "",
    pearlQtyPerUnitMillis: 10_000,
    claspQtyPerUnitMillis: 1000,
    activeBuildIds: [],
    voidedBuildIds: [],
  }),
  choices: (): Array<Choice<InventoryAction>> => [
    choice<InventoryAction>(
      { kind: "purchase", qtyUnits: 15, totalCents: 300 },
      2
    ),
    choice<InventoryAction>({ kind: "adjust", deltaUnits: -5 }, 1),
    choice<InventoryAction>({ kind: "build", qty: 1 }, 3),
    choice<InventoryAction>({ kind: "build", qty: 3 }, 1),
    choice<InventoryAction>({ kind: "voidLast" }, 2),
    choice<InventoryAction>({ kind: "adjustFinishedStock", deltaQty: 2 }, 1),
    choice<InventoryAction>({ kind: "adjustFinishedStock", deltaQty: -1 }, 1),
    choice<InventoryAction>({ kind: "sell", qty: 1, channel: "direct" }, 3),
    choice<InventoryAction>({ kind: "sell", qty: 2, channel: "wholesale" }, 1),
    choice<InventoryAction>({ kind: "voidLastSale" }, 2),
    choice<InventoryAction>({ kind: "forecast" }, 1),
  ],
  act: (w, action) => {
    w.hosts.inventory.send(action);
  },
  reply: (w, sent, rawReply) => {
    const reply = rawReply as {
      readonly status: number;
      readonly buildId?: string | null;
      readonly canBuild?: number | null;
    };
    const allowed: Readonly<
      Record<InventoryAction["kind"], ReadonlyArray<number>>
    > = {
      purchase: [201],
      adjust: [201, 400],
      build: [201, 409],
      voidLast: [200, 404, 409],
      adjustFinishedStock: [200, 409],
      sell: [201, 409],
      voidLastSale: [200, 404, 409],
      forecast: [200],
    };
    expect(
      allowed[sent.action.kind].includes(reply.status),
      `${sent.action.kind} returned allowed HTTP status ${reply.status}`
    ).toEqual(true);
    if (sent.action.kind === "build" && reply.status === 201 && reply.buildId) {
      w.state.activeBuildIds.push(reply.buildId);
    }
    if (
      sent.action.kind === "voidLast" &&
      reply.status === 200 &&
      reply.buildId
    ) {
      w.state.voidedBuildIds.push(reply.buildId);
    }
  },
  check: (w) => {
    const snap = w.snapshots.inventory;
    const sumMap = new Map(
      snap.movementSums.map((s) => [s.material_id, s.net_millis])
    );

    for (const mat of snap.materials) {
      expect(
        mat.stock_qty_millis >= 0,
        "material stock never goes negative"
      ).toEqual(true);
      expect(
        mat.stock_qty_millis,
        "material stock equals exact sum of movement ledger"
      ).toEqual(sumMap.get(mat.id) ?? 0);
    }

    expect(
      snap.finishedStockQty >= 0,
      "finished stock never goes negative"
    ).toEqual(true);

    expect(
      snap.finishedStockQty,
      "finished stock equals active builds + manual adjustments - active sales"
    ).toEqual(snap.expectedFinishedStockQty);

    expect(
      snap.activeSalesCount >= 0,
      "active sales count is non-negative"
    ).toEqual(true);

    expect(
      snap.forecastCanBuild !== null && snap.forecastCanBuild >= 0,
      "forecast capacity is valid and non-negative"
    ).toEqual(true);
  },
});
