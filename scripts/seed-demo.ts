import { mkdirSync } from "node:fs";
import path from "node:path";

import type { D1Database } from "@cloudflare/workers-types";
import { Effect } from "effect";
import { Miniflare } from "miniflare";

import { toCostMicros, toQtyMillis } from "../src/domain/types.ts";
import { Db } from "../src/services/Db.ts";

export const DEMO_MATERIALS = [
  {
    name: "6mm Freshwater Pearl",
    category: "pearl" as const,
    supplierName: "Once Beads Atelier",
    supplierCode: "PRL-06-WHT",
    unit: "pcs" as const,
    stockQtyMillis: toQtyMillis(240),
    lowStockThresholdMillis: toQtyMillis(60),
    currentUnitCostMicros: toCostMicros(150),
    notes: "Grade AA cream-white oval pearls",
  },
  {
    name: "18k Gold Box Chain (1.2mm)",
    category: "chain" as const,
    supplierName: "Libertad Findings",
    supplierCode: "CH-18G-BOX",
    unit: "cm" as const,
    stockQtyMillis: toQtyMillis(320),
    lowStockThresholdMillis: toQtyMillis(100),
    currentUnitCostMicros: toCostMicros(95),
    notes: "Tarnish-resistant PVD stainless base",
  },
  {
    name: "10mm Lobster Clasp (Gold)",
    category: "clasp" as const,
    supplierName: "Libertad Findings",
    supplierCode: "CLP-10-G",
    unit: "pcs" as const,
    stockQtyMillis: toQtyMillis(45),
    lowStockThresholdMillis: toQtyMillis(15),
    currentUnitCostMicros: toCostMicros(350),
    notes: "Standard necklace & bracelet clasp",
  },
  {
    name: "4mm Jump Ring (Gold)",
    category: "finding" as const,
    supplierName: "Libertad Findings",
    supplierCode: "JR-04-G",
    unit: "pcs" as const,
    stockQtyMillis: toQtyMillis(180),
    lowStockThresholdMillis: toQtyMillis(40),
    currentUnitCostMicros: toCostMicros(25),
    notes: "20 gauge open jump rings",
  },
  {
    name: "0.35mm Beading Wire",
    category: "wire" as const,
    supplierName: "Once Beads Atelier",
    supplierCode: "WR-035-CLR",
    unit: "cm" as const,
    stockQtyMillis: toQtyMillis(500),
    lowStockThresholdMillis: toQtyMillis(120),
    currentUnitCostMicros: toCostMicros(20),
    notes: "7-strand coated nylon wire",
  },
] as const;

export const runSyntheticSeed = (db: D1Database) =>
  Effect.gen(function* () {
    const existing = yield* Db.pipe(Effect.flatMap((d) => d.listMaterials()));
    if (existing.length > 0) {
      return { seeded: false, materials: existing.length };
    }

    const dbService = yield* Db;
    const createdMaterials = [];
    for (const mat of DEMO_MATERIALS) {
      const created = yield* dbService.createMaterial(mat);
      createdMaterials.push(created);
    }

    const [pearl, chain, clasp, jumpRing, wire] = createdMaterials;
    if (pearl && chain && clasp && jumpRing && wire) {
      yield* dbService.createDesign({
        name: "Perla Classic Necklace",
        sku: "NCK-PRL-01",
        category: "necklace",
        wholesalePriceMicros: toCostMicros(18_000),
        retailPriceMicros: toCostMicros(28_000),
        notes: "Signature 40cm pearl strand",
        recipe: [
          { materialId: pearl.id, qtyPerUnitMillis: toQtyMillis(42) },
          { materialId: wire.id, qtyPerUnitMillis: toQtyMillis(44) },
          { materialId: clasp.id, qtyPerUnitMillis: toQtyMillis(1) },
          { materialId: jumpRing.id, qtyPerUnitMillis: toQtyMillis(2) },
        ],
      });

      yield* dbService.createDesign({
        name: "Sol Minimal Chain Bracelet",
        sku: "BRC-SOL-01",
        category: "bracelet",
        wholesalePriceMicros: toCostMicros(12_000),
        retailPriceMicros: toCostMicros(18_000),
        notes: "Everyday 17cm gold box chain bracelet",
        recipe: [
          { materialId: chain.id, qtyPerUnitMillis: toQtyMillis(17) },
          { materialId: clasp.id, qtyPerUnitMillis: toQtyMillis(1) },
          { materialId: jumpRing.id, qtyPerUnitMillis: toQtyMillis(2) },
          { materialId: pearl.id, qtyPerUnitMillis: toQtyMillis(1) },
        ],
      });
    }

    return { seeded: true, materials: createdMaterials.length };
  }).pipe(Effect.provide(Db.fromD1(db)));

if (import.meta.main) {
  const persistDir = path.resolve(process.cwd(), ".wrangler/demo-seed");
  mkdirSync(persistDir, { recursive: true });
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: "seed-worker",
          compatibilityDate: "2026-08-25",
          manifest: {
            mainModule: "index.js",
            modules: {
              "index.js": {
                type: "esm",
                contents: 'export default { fetch: () => new Response("ok") };',
              },
            },
          },
          env: {
            DB: { type: "d1", id: "warehouse-demo" },
          },
        },
      },
    ],
  });
  try {
    const d1 = (await mf.getD1Database("DB")) as unknown as D1Database;
    const { readdirSync, readFileSync } = await import("node:fs");
    const migrationsDir = path.resolve(process.cwd(), "migrations");
    const migrationFiles = readdirSync(migrationsDir)
      .filter((name) => name.endsWith(".sql"))
      .toSorted();
    const allStatements = migrationFiles.flatMap((file) => {
      const sql = readFileSync(path.resolve(migrationsDir, file), "utf-8");
      return sql
        .split(";")
        .map((s) => s.replaceAll(/\s+/gu, " ").trim())
        .filter((s) => s.length > 0)
        .map((s) => `${s};`);
    });
    await d1.exec(allStatements.join("\n"));
    const result = await Effect.runPromise(runSyntheticSeed(d1));
    console.log("Synthetic demo seed result:", JSON.stringify(result));
  } finally {
    await mf.dispose();
  }
}
