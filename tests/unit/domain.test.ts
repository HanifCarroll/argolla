import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/vitest";
import { describe, expect, it } from "vitest";

import {
  computeBatchPlan,
  computeDesignForecast,
} from "../../src/domain/forecast.ts";
import {
  LAST_3_MONTHS_FILTER,
  computeCumulativeProfitCurve,
  computeFilteredSoldUnitsFromRollups,
  computeSalesOverview,
  computeSalesOverviewFromRollups,
  computeSoldTotalsByDesign,
  filterSales,
  formatArgentinePercent,
  formatSaleDateGroupLabel,
  listAvailableSaleMonths,
  listAvailableSaleMonthsFromRollups,
  resolveAllowedMonthSet,
  toArgentinaDayKey,
  toArgentinaMonthKey,
} from "../../src/domain/sales.ts";
import {
  computeLineCostMicros,
  formatMoneyMicros,
  formatQtyWithUnit,
  toCostMicros,
  toQtyMillis,
  type Design,
  type DesignWithRecipe,
  type Material,
  type RecipeLine,
  type SaleRecord,
} from "../../src/domain/types.ts";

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
  wholesalePrice: number | null = 20,
  finishedStockQty = 0,
  localStockQty = 0
): Design => ({
  id,
  name,
  sku: `SKU-${id}`,
  category: "necklace",
  wholesalePriceMicros:
    wholesalePrice === null ? null : toCostMicros(wholesalePrice),
  retailPriceMicros: retailPrice === null ? null : toCostMicros(retailPrice),
  finishedStockQty,
  localStockQty,
  notes: "",
  createdAt: "2026-12-13T00:00:00.000Z",
  updatedAt: "2026-12-13T00:00:00.000Z",
  archivedAt: null,
});

describe("domain forecasting, costing, and sales summaries", () => {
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

    const necklace = makeDesign("d1", "Pearl Necklace", 35, 20, 4);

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
    expect(forecast1.finishedStockQty).toBe(4);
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

  it("summarizes finished stock value, direct vs wholesale revenue, profit, and excludes voided sales", () => {
    const designs: ReadonlyArray<DesignWithRecipe> = [
      {
        design: makeDesign("d1", "Collar Perla", 24_000, 16_000, 4),
        recipe: [],
        photos: [],
        unitCostMicros: toCostMicros(8400),
        canBuild: 6,
      },
      {
        design: makeDesign("d2", "Aros Mini", null, 11_000, 2),
        recipe: [],
        photos: [],
        unitCostMicros: toCostMicros(4000),
        canBuild: 5,
      },
    ];

    const sales: ReadonlyArray<SaleRecord> = [
      {
        id: "sal-1",
        designId: "d1",
        designName: "Collar Perla",
        quantitySold: 2,
        channel: "direct",
        stockSource: "studio",
        commissionId: null,
        clientName: "",
        isCustom: false,
        unitPriceMicros: toCostMicros(24_000),
        totalRevenueMicros: toCostMicros(48_000),
        unitCostMicros: toCostMicros(8400),
        totalCostMicros: toCostMicros(16_800),
        status: "active",
        notes: "Feria",
        soldAt: "2026-12-26T14:00:00.000Z",
        voidedAt: null,
      },
      {
        id: "sal-2",
        designId: "d2",
        designName: "Aros Mini",
        quantitySold: 3,
        channel: "wholesale",
        stockSource: "studio",
        commissionId: null,
        clientName: "",
        isCustom: false,
        unitPriceMicros: toCostMicros(11_000),
        totalRevenueMicros: toCostMicros(33_000),
        unitCostMicros: toCostMicros(4000),
        totalCostMicros: toCostMicros(12_000),
        status: "active",
        notes: "Local Palermo",
        soldAt: "2026-11-18T14:00:00.000Z",
        voidedAt: null,
      },
      {
        id: "sal-3",
        designId: "d1",
        designName: "Collar Perla",
        quantitySold: 5,
        channel: "direct",
        stockSource: "studio",
        commissionId: null,
        clientName: "",
        isCustom: false,
        unitPriceMicros: toCostMicros(24_000),
        totalRevenueMicros: toCostMicros(120_000),
        unitCostMicros: toCostMicros(8400),
        totalCostMicros: toCostMicros(42_000),
        status: "voided",
        notes: "Anulada",
        soldAt: "2026-12-25T14:00:00.000Z",
        voidedAt: "2026-12-25T15:00:00.000Z",
      },
    ];

    expect(listAvailableSaleMonths(sales)).toEqual(["2026-12", "2026-11"]);

    const allSummary = computeSalesOverview(designs, sales, null);
    expect(allSummary.inStockUnits).toBe(6);
    expect(allSummary.inStockModelsCount).toBe(2);
    expect(allSummary.inStockValueMicros).toBe(
      toCostMicros(4 * 24_000 + 2 * 11_000)
    );
    expect(allSummary.soldUnits).toBe(5);
    expect(allSummary.soldRevenueMicros).toBe(toCostMicros(81_000));
    expect(allSummary.soldCostMicros).toBe(toCostMicros(28_800));
    expect(allSummary.soldProfitMicros).toBe(toCostMicros(52_200));
    expect(allSummary.directRevenueMicros).toBe(toCostMicros(48_000));
    expect(allSummary.wholesaleRevenueMicros).toBe(toCostMicros(33_000));

    const decSummary = computeSalesOverview(designs, sales, "2026-12");
    expect(decSummary.soldUnits).toBe(2);
    expect(decSummary.soldRevenueMicros).toBe(toCostMicros(48_000));

    const byDesign = computeSoldTotalsByDesign(sales);
    expect(byDesign.get("d1")?.soldQty).toBe(2);
    expect(byDesign.get("d2")?.soldQty).toBe(3);

    expect(filterSales(sales, { channel: "wholesale" })).toHaveLength(1);
    expect(
      filterSales(sales, { monthKey: "2026-12", includeVoided: false })
    ).toHaveLength(1);
  });

  it("groups Argentina evening sales on the Buenos Aires calendar day and month", () => {
    // 2026-12-26 21:30 ART is 2026-12-27T00:30:00.000Z
    const eveningDec26 = "2026-12-27T00:30:00.000Z";
    const sameNightNow = "2026-12-27T01:00:00.000Z";
    const nextDayNow = "2026-12-27T15:00:00.000Z";
    const twoDaysLaterNow = "2026-12-28T15:00:00.000Z";

    expect(toArgentinaDayKey(eveningDec26)).toBe("2026-12-26");
    expect(toArgentinaMonthKey(eveningDec26)).toBe("2026-12");
    expect(formatSaleDateGroupLabel(eveningDec26, sameNightNow)).toBe("Hoy");
    expect(formatSaleDateGroupLabel(eveningDec26, nextDayNow)).toBe("Ayer");
    expect(formatSaleDateGroupLabel(eveningDec26, twoDaysLaterNow)).toBe(
      "26 dic"
    );

    // 2026-12-31 22:30 ART is 2027-01-01T01:30:00.000Z -> must stay in 2026-12
    const newYearsEveLate = "2027-01-01T01:30:00.000Z";
    expect(toArgentinaDayKey(newYearsEveLate)).toBe("2026-12-31");
    expect(toArgentinaMonthKey(newYearsEveLate)).toBe("2026-12");
    expect(
      formatSaleDateGroupLabel(eveningDec26, "2027-02-10T15:00:00.000Z")
    ).toBe("26 dic 2026");

    // Rollup summaries and Argentine percentage formatting
    const rollups = [
      {
        monthKey: "2026-12",
        channel: "direct" as const,
        saleCount: 150,
        unitsSold: 180,
        revenueMicros: toCostMicros(3_600_000),
        costMicros: toCostMicros(1_280_000),
      },
      {
        monthKey: "2026-12",
        channel: "wholesale" as const,
        saleCount: 80,
        unitsSold: 100,
        revenueMicros: toCostMicros(1_500_000),
        costMicros: toCostMicros(600_000),
      },
    ];
    const overview = computeSalesOverviewFromRollups([], rollups, "2026-12");
    expect(overview.soldUnits).toBe(280);
    expect(overview.soldCount).toBe(230);
    expect(
      computeFilteredSoldUnitsFromRollups(rollups, "wholesale", "2026-12")
    ).toBe(100);
    expect(formatArgentinePercent(63.1)).toBe("63,1%");
  });

  it("formats sub-cent money and fractional quantities", () => {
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

  it("computes accumulated net profit, channel net margins, cash balance, consignment value, and cumulative curve", () => {
    const design = makeDesign(
      "d-consign",
      "Collar Consign",
      30_000,
      14_000,
      2,
      5
    );
    const designs: ReadonlyArray<DesignWithRecipe> = [
      {
        design,
        recipe: [],
        photos: [],
        unitCostMicros: toCostMicros(6000),
        canBuild: 3,
      },
    ];
    const rollups = [
      {
        monthKey: "2026-12",
        channel: "direct" as const,
        saleCount: 2,
        unitsSold: 3,
        revenueMicros: toCostMicros(90_000),
        costMicros: toCostMicros(18_000),
      },
      {
        monthKey: "2026-12",
        channel: "wholesale" as const,
        saleCount: 1,
        unitsSold: 2,
        revenueMicros: toCostMicros(36_000),
        costMicros: toCostMicros(12_000),
      },
      {
        monthKey: "2026-08",
        channel: "direct" as const,
        saleCount: 1,
        unitsSold: 1,
        revenueMicros: toCostMicros(30_000),
        costMicros: toCostMicros(6000),
      },
    ];
    const expenses = [
      {
        monthKey: "2026-12",
        expenseCount: 1,
        totalAmountMicros: toCostMicros(10_000),
      },
      {
        monthKey: "2026-08",
        expenseCount: 1,
        totalAmountMicros: toCostMicros(2000),
      },
    ];
    const purchases = [
      {
        monthKey: "2026-12",
        purchaseCount: 1,
        totalCostMicros: toCostMicros(50_000),
      },
    ];
    const allowed3m = resolveAllowedMonthSet(
      LAST_3_MONTHS_FILTER,
      "2026-12-27T15:00:00.000Z"
    );

    const summary = computeSalesOverviewFromRollups(designs, rollups, null, {
      allowedMonths: allowed3m,
      expensesMonthlyRollups: expenses,
      materialPurchasesMonthlyRollups: purchases,
    });

    expect(summary.localStockUnits).toBe(5);
    expect(summary.localStockValueMicros).toBe(toCostMicros(5 * 14_000));
    expect(summary.soldRevenueMicros).toBe(toCostMicros(126_000));
    expect(summary.soldCostMicros).toBe(toCostMicros(30_000));
    expect(summary.extraExpensesMicros).toBe(toCostMicros(10_000));
    expect(summary.netProfitMicros).toBe(toCostMicros(86_000));
    expect(summary.directProfitMicros).toBe(toCostMicros(72_000));
    expect(summary.wholesaleProfitMicros).toBe(toCostMicros(24_000));
    expect(summary.materialPurchasesMicros).toBe(toCostMicros(50_000));
    expect(summary.cashBalanceMicros).toBe(toCostMicros(66_000));

    const curve = computeCumulativeProfitCurve(
      [
        {
          dayKey: "2026-12-10",
          monthKey: "2026-12",
          soldQty: 2,
          directRevenueMicros: toCostMicros(60_000),
          directCostMicros: toCostMicros(12_000),
          wholesaleRevenueMicros: 0,
          wholesaleCostMicros: 0,
        },
        {
          dayKey: "2026-12-18",
          monthKey: "2026-12",
          soldQty: 3,
          directRevenueMicros: toCostMicros(30_000),
          directCostMicros: toCostMicros(6000),
          wholesaleRevenueMicros: toCostMicros(36_000),
          wholesaleCostMicros: toCostMicros(12_000),
        },
        {
          dayKey: "2026-08-05",
          monthKey: "2026-08",
          soldQty: 1,
          directRevenueMicros: toCostMicros(30_000),
          directCostMicros: toCostMicros(6000),
          wholesaleRevenueMicros: 0,
          wholesaleCostMicros: 0,
        },
      ],
      allowed3m
    );
    const curveWithExpenses = computeCumulativeProfitCurve(
      [
        {
          dayKey: "2026-12-10",
          monthKey: "2026-12",
          soldQty: 2,
          directRevenueMicros: toCostMicros(60_000),
          directCostMicros: toCostMicros(12_000),
          wholesaleRevenueMicros: 0,
          wholesaleCostMicros: 0,
        },
        {
          dayKey: "2026-12-18",
          monthKey: "2026-12",
          soldQty: 3,
          directRevenueMicros: toCostMicros(30_000),
          directCostMicros: toCostMicros(6000),
          wholesaleRevenueMicros: toCostMicros(36_000),
          wholesaleCostMicros: toCostMicros(12_000),
        },
      ],
      allowed3m,
      [
        {
          dayKey: "2026-12-14",
          monthKey: "2026-12",
          totalAmountMicros: toCostMicros(10_000),
        },
      ]
    );
    expect(curve).toHaveLength(2);
    expect(curveWithExpenses).toHaveLength(3);
    expect(curveWithExpenses[0]?.cumulativeProfitMicros).toBe(
      toCostMicros(48_000)
    );
    expect(curveWithExpenses[1]?.cumulativeProfitMicros).toBe(
      toCostMicros(38_000)
    );
    expect(curveWithExpenses.at(-1)?.cumulativeProfitMicros).toBe(
      summary.netProfitMicros
    );
  });

  it("reconciles curve endpoint with expected net profit beyond daily cap and falls back for older months", () => {
    const trailingDay = [
      {
        dayKey: "2026-12-27",
        monthKey: "2026-12",
        soldQty: 1,
        directRevenueMicros: toCostMicros(100),
        directCostMicros: 0,
        wholesaleRevenueMicros: 0,
        wholesaleCostMicros: 0,
      },
    ];
    const shifted = computeCumulativeProfitCurve(trailingDay, null, [], {
      expectedTotalNetMicros: toCostMicros(36_600),
      hasActivity: true,
    });
    expect(shifted).toHaveLength(1);
    expect(shifted.at(-1)?.cumulativeProfitMicros).toBe(toCostMicros(36_600));

    const olderMonthFallback = computeCumulativeProfitCurve(
      trailingDay,
      new Set(["2024-01"]),
      [],
      {
        expectedTotalNetMicros: toCostMicros(100),
        fallbackPeriodKey: "2024-01",
        hasActivity: true,
      }
    );
    expect(olderMonthFallback).toHaveLength(1);
    expect(olderMonthFallback[0]?.cumulativeProfitMicros).toBe(
      toCostMicros(100)
    );

    const months = listAvailableSaleMonthsFromRollups(
      [],
      [],
      [
        {
          monthKey: "2026-09",
          purchaseCount: 1,
          totalCostMicros: toCostMicros(15_000),
        },
      ]
    );
    expect(months).toEqual(["2026-09"]);
  });

  it("uses Spanish fallback labels when a recipe references a missing material", () => {
    const forecast = computeDesignForecast(
      {
        id: "des-missing",
        name: "Collar Fantasma",
        sku: "CF-1",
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
      [
        {
          designId: "des-missing",
          materialId: "mat-gone",
          qtyPerUnitMillis: toQtyMillis(1),
          notes: "",
        },
      ],
      new Map()
    );
    expect(forecast.lines[0]?.materialName).toBe("Insumo eliminado");
    expect(forecast.lines[0]?.supplierName).toBe("Sin local");

    const plan = computeBatchPlan(
      [{ designId: "des-missing", desiredQty: 2 }],
      new Map([
        [
          "des-missing",
          [
            {
              designId: "des-missing",
              materialId: "mat-gone",
              qtyPerUnitMillis: toQtyMillis(1),
              notes: "",
            },
          ],
        ],
      ]),
      new Map()
    );
    expect(plan.shortfalls[0]?.materialName).toBe("Insumo eliminado");
    expect(plan.shortfalls[0]?.supplierName).toBe("Sin local");
  });
});
