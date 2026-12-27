import type {
  DesignSalesTotal,
  DesignWithRecipe,
  SaleChannel,
  SaleRecord,
  SalesMonthlyRollup,
} from "./types.ts";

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

const ARGENTINA_OFFSET_MS = -3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const SPANISH_MONTHS_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
] as const;

const shiftToArgentinaIso = (isoTimestamp: string): string => {
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return isoTimestamp;
  return new Date(ms + ARGENTINA_OFFSET_MS).toISOString();
};

export const toArgentinaDayKey = (isoTimestamp: string): string =>
  shiftToArgentinaIso(isoTimestamp).slice(0, 10);

export const toArgentinaMonthKey = (isoTimestamp: string): string =>
  shiftToArgentinaIso(isoTimestamp).slice(0, 7);

export const formatSaleDateGroupLabel = (
  soldAtIso: string,
  nowIso: string
): string => {
  const dayKey = toArgentinaDayKey(soldAtIso);
  const nowMs = Date.parse(nowIso);
  if (Number.isFinite(nowMs)) {
    const todayKey = new Date(nowMs + ARGENTINA_OFFSET_MS)
      .toISOString()
      .slice(0, 10);
    if (dayKey === todayKey) return "Hoy";
    const yesterdayKey = new Date(nowMs - DAY_MS + ARGENTINA_OFFSET_MS)
      .toISOString()
      .slice(0, 10);
    if (dayKey === yesterdayKey) return "Ayer";
  }

  const parts = dayKey.split("-");
  const monthIdx = Number(parts[1] ?? "0") - 1;
  const dayNum = Number(parts[2] ?? "0");
  const shortMonth =
    monthIdx >= 0 && monthIdx < 12
      ? (SPANISH_MONTHS_SHORT[monthIdx] ?? "")
      : "";
  if (dayNum > 0 && shortMonth) {
    const saleYear = parts[0] ?? "";
    const nowYear = Number.isFinite(nowMs)
      ? new Date(nowMs + ARGENTINA_OFFSET_MS).toISOString().slice(0, 4)
      : "";
    if (nowYear && saleYear && saleYear !== nowYear) {
      return `${dayNum} ${shortMonth} ${saleYear}`;
    }
    return `${dayNum} ${shortMonth}`;
  }
  return dayKey;
};

export const formatArgentinePercent = (pct: number): string =>
  `${String(pct).replace(".", ",")}%`;

export const listAvailableSaleMonthsFromRollups = (
  rollups: ReadonlyArray<SalesMonthlyRollup>
): ReadonlyArray<string> => {
  const months = new Set<string>();
  for (const row of rollups) {
    if (row.monthKey.length === 7) {
      months.add(row.monthKey);
    }
  }
  return [...months].toSorted((a, b) => b.localeCompare(a));
};

export const listAvailableSaleMonths = (
  sales: ReadonlyArray<SaleRecord>
): ReadonlyArray<string> => {
  const months = new Set<string>();
  for (const sale of sales) {
    if (sale.status !== "active") continue;
    const key = toArgentinaMonthKey(sale.soldAt);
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
    if (monthKey && toArgentinaMonthKey(sale.soldAt) !== monthKey) return false;
    return true;
  });
};

export const toDesignSalesMap = (
  designTotals: ReadonlyArray<DesignSalesTotal>
): ReadonlyMap<string, DesignSalesTotals> => {
  const map = new Map<string, DesignSalesTotals>();
  for (const row of designTotals) {
    map.set(row.designId, {
      soldQty: row.soldQty,
      soldRevenueMicros: row.soldRevenueMicros,
      soldProfitMicros: row.soldRevenueMicros - row.soldCostMicros,
    });
  }
  return map;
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

export const computeFilteredSoldUnitsFromRollups = (
  rollups: ReadonlyArray<SalesMonthlyRollup>,
  channel: "all" | SaleChannel,
  monthKey: string | null = null
): number => {
  let units = 0;
  for (const row of rollups) {
    if (monthKey && row.monthKey !== monthKey) continue;
    if (channel !== "all" && row.channel !== channel) continue;
    units += row.unitsSold;
  }
  return units;
};

const computeInStockSummary = (designs: ReadonlyArray<DesignWithRecipe>) => {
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
  return { inStockUnits, inStockModelsCount, inStockValueMicros };
};

export const computeSalesOverviewFromRollups = (
  designs: ReadonlyArray<DesignWithRecipe>,
  rollups: ReadonlyArray<SalesMonthlyRollup>,
  monthKey: string | null = null
): SalesOverviewSummary => {
  const { inStockUnits, inStockModelsCount, inStockValueMicros } =
    computeInStockSummary(designs);

  let soldUnits = 0;
  let soldCount = 0;
  let soldRevenueMicros = 0;
  let soldCostMicros = 0;
  let directUnits = 0;
  let directRevenueMicros = 0;
  let wholesaleUnits = 0;
  let wholesaleRevenueMicros = 0;

  for (const row of rollups) {
    if (monthKey && row.monthKey !== monthKey) continue;
    soldCount += row.saleCount;
    soldUnits += row.unitsSold;
    soldRevenueMicros += row.revenueMicros;
    soldCostMicros += row.costMicros;
    if (row.channel === "direct") {
      directUnits += row.unitsSold;
      directRevenueMicros += row.revenueMicros;
    } else {
      wholesaleUnits += row.unitsSold;
      wholesaleRevenueMicros += row.revenueMicros;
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

export const computeSalesOverview = (
  designs: ReadonlyArray<DesignWithRecipe>,
  sales: ReadonlyArray<SaleRecord>,
  monthKey: string | null = null
): SalesOverviewSummary => {
  const byKey = new Map<string, SalesMonthlyRollup>();
  for (const sale of sales) {
    if (sale.status !== "active") continue;
    const mk = toArgentinaMonthKey(sale.soldAt);
    const key = `${mk}:${sale.channel}`;
    const prev = byKey.get(key);
    if (prev) {
      byKey.set(key, {
        ...prev,
        saleCount: prev.saleCount + 1,
        unitsSold: prev.unitsSold + sale.quantitySold,
        revenueMicros: prev.revenueMicros + sale.totalRevenueMicros,
        costMicros: prev.costMicros + sale.totalCostMicros,
      });
    } else {
      byKey.set(key, {
        monthKey: mk,
        channel: sale.channel,
        saleCount: 1,
        unitsSold: sale.quantitySold,
        revenueMicros: sale.totalRevenueMicros,
        costMicros: sale.totalCostMicros,
      });
    }
  }
  return computeSalesOverviewFromRollups(
    designs,
    [...byKey.values()],
    monthKey
  );
};
