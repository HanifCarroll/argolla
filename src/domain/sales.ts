import type { DesignWithRecipe, SaleChannel, SaleRecord } from "./types.ts";

export interface DesignSalesTotals {
  readonly soldQty: number;
  readonly soldRevenueMicros: number;
  readonly soldProfitMicros: number;
}

export interface SalesOverviewSummary {
  readonly inStockUnits: number;
  readonly inStockModelsCount: number;
  readonly inStockValueMicros: number;
  readonly soldUnits: number;
  readonly soldCount: number;
  readonly soldRevenueMicros: number;
  readonly soldCostMicros: number;
  readonly soldProfitMicros: number;
  readonly grossMarginPct: number | null;
  readonly directUnits: number;
  readonly directRevenueMicros: number;
  readonly wholesaleUnits: number;
  readonly wholesaleRevenueMicros: number;
}

export const extractMonthKey = (isoTimestamp: string): string =>
  isoTimestamp.slice(0, 7);

export const listAvailableSaleMonths = (
  sales: ReadonlyArray<SaleRecord>
): ReadonlyArray<string> => {
  const months = new Set<string>();
  for (const sale of sales) {
    if (sale.status !== "active") continue;
    const key = extractMonthKey(sale.soldAt);
    if (key.length === 7) {
      months.add(key);
    }
  }
  return [...months].toSorted((a, b) => b.localeCompare(a));
};

export const filterSales = (
  sales: ReadonlyArray<SaleRecord>,
  options: {
    readonly channel?: "all" | SaleChannel;
    readonly monthKey?: string | null;
    readonly includeVoided?: boolean;
  } = {}
): ReadonlyArray<SaleRecord> => {
  const channel = options.channel ?? "all";
  const monthKey = options.monthKey ?? null;
  const includeVoided = options.includeVoided ?? true;

  return sales.filter((sale) => {
    if (!includeVoided && sale.status !== "active") return false;
    if (channel !== "all" && sale.channel !== channel) return false;
    if (monthKey && extractMonthKey(sale.soldAt) !== monthKey) return false;
    return true;
  });
};

export const computeSoldTotalsByDesign = (
  sales: ReadonlyArray<SaleRecord>
): ReadonlyMap<string, DesignSalesTotals> => {
  const map = new Map<string, DesignSalesTotals>();
  for (const sale of sales) {
    if (sale.status !== "active") continue;
    const prev = map.get(sale.designId);
    const profit = sale.totalRevenueMicros - sale.totalCostMicros;
    if (prev) {
      map.set(sale.designId, {
        soldQty: prev.soldQty + sale.quantitySold,
        soldRevenueMicros: prev.soldRevenueMicros + sale.totalRevenueMicros,
        soldProfitMicros: prev.soldProfitMicros + profit,
      });
    } else {
      map.set(sale.designId, {
        soldQty: sale.quantitySold,
        soldRevenueMicros: sale.totalRevenueMicros,
        soldProfitMicros: profit,
      });
    }
  }
  return map;
};

export const computeSalesOverview = (
  designs: ReadonlyArray<DesignWithRecipe>,
  sales: ReadonlyArray<SaleRecord>,
  monthKey: string | null = null
): SalesOverviewSummary => {
  let inStockUnits = 0;
  let inStockModelsCount = 0;
  let inStockValueMicros = 0;

  for (const entry of designs) {
    const qty = entry.design.finishedStockQty;
    if (qty > 0) {
      inStockUnits += qty;
      inStockModelsCount += 1;
      const unitVal =
        entry.design.retailPriceMicros ??
        entry.design.wholesalePriceMicros ??
        entry.unitCostMicros;
      inStockValueMicros += qty * unitVal;
    }
  }

  let soldUnits = 0;
  let soldCount = 0;
  let soldRevenueMicros = 0;
  let soldCostMicros = 0;
  let directUnits = 0;
  let directRevenueMicros = 0;
  let wholesaleUnits = 0;
  let wholesaleRevenueMicros = 0;

  for (const sale of sales) {
    if (sale.status !== "active") continue;
    if (monthKey && extractMonthKey(sale.soldAt) !== monthKey) continue;
    soldCount += 1;
    soldUnits += sale.quantitySold;
    soldRevenueMicros += sale.totalRevenueMicros;
    soldCostMicros += sale.totalCostMicros;
    if (sale.channel === "direct") {
      directUnits += sale.quantitySold;
      directRevenueMicros += sale.totalRevenueMicros;
    } else {
      wholesaleUnits += sale.quantitySold;
      wholesaleRevenueMicros += sale.totalRevenueMicros;
    }
  }

  const soldProfitMicros = soldRevenueMicros - soldCostMicros;
  const grossMarginPct =
    soldRevenueMicros > 0
      ? Math.round((soldProfitMicros / soldRevenueMicros) * 1000) / 10
      : null;

  return {
    inStockUnits,
    inStockModelsCount,
    inStockValueMicros,
    soldUnits,
    soldCount,
    soldRevenueMicros,
    soldCostMicros,
    soldProfitMicros,
    grossMarginPct,
    directUnits,
    directRevenueMicros,
    wholesaleUnits,
    wholesaleRevenueMicros,
  };
};
