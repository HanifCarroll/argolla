import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/vitest";
import { describe, expect, it } from "vitest";

import {
  computeBatchPlan,
  computeDesignForecast,
} from "../../src/domain/forecast.ts";
import {
  computeLineCostMicros,
  formatMoneyMicros,
  formatQtyWithUnit,
  toCostMicros,
  toQtyMillis,
  type Design,
  type Material,
  type RecipeLine,
} from "../../src/domain/types.ts";
import { scoreVisionBenchmark } from "../../src/domain/vision-accuracy.ts";

const makeMaterial = (
  id: string,
  name: string,
  unit: Material["unit"],
  stock: number,
  unitCost: number,
  supplierName = "Once Beads"
): Material => ({
  id,
  name,
  category: "pearl",
  supplierName,
  supplierCode: `CODE-${id}`,
  unit,
  stockQtyMillis: toQtyMillis(stock),
  lowStockThresholdMillis: toQtyMillis(10),
  currentUnitCostMicros: toCostMicros(unitCost),
  currency: "ARS",
  notes: "",
  photoUrl: null,
  createdAt: "2026-12-13T00:00:00.000Z",
  updatedAt: "2026-12-13T00:00:00.000Z",
  archivedAt: null,
});

const makeDesign = (
  id: string,
  name: string,
  retailPrice: number | null = 30,
  wholesalePrice: number | null = 20
): Design => ({
  id,
  name,
  sku: `SKU-${id}`,
  category: "necklace",
  wholesalePriceMicros:
    wholesalePrice === null ? null : toCostMicros(wholesalePrice),
  retailPriceMicros: retailPrice === null ? null : toCostMicros(retailPrice),
  notes: "",
  createdAt: "2026-12-13T00:00:00.000Z",
  updatedAt: "2026-12-13T00:00:00.000Z",
  archivedAt: null,
});

describe("domain forecasting, costing, and vision accuracy", () => {
  it("computes exact unit costs, buildable capacity, bottlenecks, and batch shortfalls", () => {
    const pearl = makeMaterial(
      "m1",
      "6mm Pearl",
      "pcs",
      90,
      0.12,
      "Once Beads"
    );
    const chain = makeMaterial("m2", "Gold Chain", "cm", 120, 0.08, "Libertad");
    const clasp = makeMaterial(
      "m3",
      "Lobster Clasp",
      "pcs",
      4,
      0.35,
      "Libertad"
    );
    const materialsById = new Map([
      [pearl.id, pearl],
      [chain.id, chain],
      [clasp.id, clasp],
    ]);

    const necklace = makeDesign("d1", "Pearl Necklace", 35);

    const necklaceRecipe: ReadonlyArray<RecipeLine> = [
      {
        designId: "d1",
        materialId: "m1",
        qtyPerUnitMillis: toQtyMillis(40),
        notes: "",
      },
      {
        designId: "d1",
        materialId: "m3",
        qtyPerUnitMillis: toQtyMillis(1),
        notes: "",
      },
    ];
    const braceletRecipe: ReadonlyArray<RecipeLine> = [
      {
        designId: "d2",
        materialId: "m2",
        qtyPerUnitMillis: toQtyMillis(18),
        notes: "",
      },
      {
        designId: "d2",
        materialId: "m3",
        qtyPerUnitMillis: toQtyMillis(1),
        notes: "",
      },
    ];

    const forecast1 = computeDesignForecast(
      necklace,
      necklaceRecipe,
      materialsById
    );
    expect(forecast1.canBuild).toBe(2);
    expect(forecast1.unitCostMicros).toBe(toCostMicros(40 * 0.12 + 0.35));
    expect(forecast1.bottleneckMaterialNames).toEqual(["6mm Pearl"]);
    expect(forecast1.wholesalePriceMicros).toBe(toCostMicros(20));
    expect(forecast1.wholesaleMarginPct).toBeCloseTo(74.3, 1);
    expect(forecast1.grossMarginPct).toBeCloseTo(85.3, 1);

    const plan = computeBatchPlan(
      [
        { designId: "d1", desiredQty: 3 },
        { designId: "d2", desiredQty: 3 },
      ],
      new Map([
        ["d1", necklaceRecipe],
        ["d2", braceletRecipe],
      ]),
      materialsById
    );

    expect(plan.canFulfillAll).toBeFalsy();
    expect(plan.shortfalls.map((s) => s.materialId)).toEqual(["m3", "m1"]);
    expect(plan.shortfalls[0]?.deficitMillis).toBe(toQtyMillis(2));
    expect(plan.shortfalls[1]?.deficitMillis).toBe(toQtyMillis(30));
  });

  it("scores AI vision accuracy metrics and cost deltas cleanly", () => {
    const pearl = makeMaterial("m1", "6mm Pearl", "pcs", 100, 0.1);
    const chain = makeMaterial("m2", "Gold Chain", "cm", 100, 0.05);
    const materialsById = new Map([
      [pearl.id, pearl],
      [chain.id, chain],
    ]);

    const score = scoreVisionBenchmark(
      [
        {
          materialId: "m1",
          materialName: "6mm Pearl",
          unit: "pcs",
          estimatedQtyMillis: toQtyMillis(40),
          actualQtyMillis: toQtyMillis(40),
        },
        {
          materialId: "m2",
          materialName: "Gold Chain",
          unit: "cm",
          estimatedQtyMillis: toQtyMillis(19.5),
          actualQtyMillis: toQtyMillis(20),
        },
      ],
      materialsById
    );

    expect(score.exactMatchPct).toBe(100);
    expect(score.mapePct).toBe(1.3);
    expect(score.recallPct).toBe(100);
    expect(score.precisionPct).toBe(100);
    expect(score.actualCostMicros).toBe(toCostMicros(5));
  });

  it("formats sub-cent money and fractional quantities cleanly", () => {
    expect(formatMoneyMicros(80)).toBe("$0,0080");
    expect(formatMoneyMicros(15_000)).toBe("$1,50");
    expect(formatMoneyMicros(15_000_000)).toBe("$1.500");
    expect(formatQtyWithUnit(12_500, "cm")).toBe("12,5 cm");
    expect(formatQtyWithUnit(1000, "strand")).toBe("1 tira");
    expect(formatQtyWithUnit(3000, "strand")).toBe("3 tiras");
    expect(formatQtyWithUnit(500, "strand")).toBe("0,5 tiras");
    expect(computeLineCostMicros(2500, 80)).toBe(200);
  });

  propTest(
    "buildable forecast never exceeds any recipe material stock ratio",
    property(
      gen.int(0, 500),
      gen.int(0, 500),
      gen.int(1, 50),
      gen.int(1, 50),
      (stockA, stockB, qtyA, qtyB) => {
        const matA = makeMaterial("a", "Mat A", "pcs", stockA, 0.1);
        const matB = makeMaterial("b", "Mat B", "cm", stockB, 0.05);
        const recipe: ReadonlyArray<RecipeLine> = [
          {
            designId: "d",
            materialId: "a",
            qtyPerUnitMillis: toQtyMillis(qtyA),
            notes: "",
          },
          {
            designId: "d",
            materialId: "b",
            qtyPerUnitMillis: toQtyMillis(qtyB),
            notes: "",
          },
        ];
        const forecast = computeDesignForecast(
          makeDesign("d", "Test Design"),
          recipe,
          new Map([
            ["a", matA],
            ["b", matB],
          ])
        );
        expect(forecast.canBuild * qtyA).toBeLessThanOrEqual(stockA);
        expect(forecast.canBuild * qtyB).toBeLessThanOrEqual(stockB);
        expect(forecast.canBuild).toBe(
          Math.min(Math.floor(stockA / qtyA), Math.floor(stockB / qtyB))
        );
      }
    )
  );
});
