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
import { VisionEstimator } from "../../src/services/VisionEstimator.ts";

type InventoryAction =
  | {
      readonly kind: "purchase";
      readonly qtyUnits: number;
      readonly totalCents: number;
    }
  | { readonly kind: "adjust"; readonly deltaUnits: number }
  | { readonly kind: "build"; readonly qty: number }
  | { readonly kind: "voidLast" }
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

const ORIGIN = "https://argolla.hanifcarroll.com";

const createAppHandler = (d1: D1Database) => {
  const layer = makeServerRouterLayer({
    document: (rendered) =>
      `<!doctype html><html><head>${rendered.head}</head><body><div id="app">${rendered.html}</div></body></html>`,
  }).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        AppConfig.testLayer(),
        Db.fromD1(d1),
        Auth.testLayer(),
        VisionEstimator.testLayer()
      )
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
    const dir = mkdtempSync(path.join(tmpdir(), "tear-argolla-"));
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

    return { materials, movementSums, builds, forecastCanBuild };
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
  id: "argolla-inventory-d1",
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
    if (sent.action.kind === "purchase") {
      expect(reply.status, "purchase succeeds").toEqual(201);
    } else if (sent.action.kind === "adjust") {
      expect(
        reply.status === 201 || reply.status === 400,
        "adjustment either succeeds or rejects negative balance"
      ).toEqual(true);
    } else if (sent.action.kind === "build") {
      expect(
        reply.status === 201 || reply.status === 409,
        "build either succeeds or rejects insufficient stock"
      ).toEqual(true);
      if (reply.status === 201 && reply.buildId) {
        w.state.activeBuildIds.push(reply.buildId);
      }
    } else if (sent.action.kind === "voidLast") {
      expect(
        reply.status === 200 || reply.status === 404 || reply.status === 409,
        "void returns 200, 404 when empty, or 409 on race"
      ).toEqual(true);
      if (reply.status === 200 && reply.buildId) {
        w.state.voidedBuildIds.push(reply.buildId);
      }
    } else if (sent.action.kind === "forecast") {
      expect(reply.status, "forecast succeeds").toEqual(200);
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
      snap.forecastCanBuild !== null && snap.forecastCanBuild >= 0,
      "forecast capacity is valid and non-negative"
    ).toEqual(true);
  },
});
