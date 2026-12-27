import type {
  DesignSalesTotal,
  DesignWithRecipe,
  ExpensesDailyPoint,
  ExpensesMonthlyRollup,
  MaterialPurchasesMonthlyRollup,
  SaleChannel,
  SaleRecord,
  SalesDailyProfitPoint,
  SalesMonthlyRollup,
} from "./types.ts";

export const LAST_3_MONTHS_FILTER = "__3m__";

export interface DesignSalesTotals {
  readonly soldQty: number;
  readonly soldRevenueMicros: number;
  readonly soldProfitMicros: number;
}

export interface CumulativeProfitPoint {
  readonly dayKey: string;
  readonly shortLabel: string;
  readonly dayProfitMicros: number;
  readonly cumulativeProfitMicros: number;
}

export interface SalesOverviewSummary {
  readonly inStockUnits: number;
  readonly inStockModelsCount: number;
  readonly inStockValueMicros: number;
  readonly localStockUnits: number;
  readonly localStockModelsCount: number;
  readonly localStockValueMicros: number;
  readonly soldUnits: number;
  readonly soldCount: number;
  readonly soldRevenueMicros: number;
  readonly soldCostMicros: number;
  readonly soldProfitMicros: number;
  readonly grossMarginPct: number | null;
  readonly extraExpensesMicros: number;
  readonly netProfitMicros: number;
  readonly netMarginPct: number | null;
  readonly materialPurchasesMicros: number;
  readonly cashBalanceMicros: number;
  readonly directUnits: number;
  readonly directRevenueMicros: number;
  readonly directCostMicros: number;
  readonly directProfitMicros: number;
  readonly directMarginPct: number | null;
  readonly wholesaleUnits: number;
  readonly wholesaleRevenueMicros: number;
  readonly wholesaleCostMicros: number;
  readonly wholesaleProfitMicros: number;
  readonly wholesaleMarginPct: number | null;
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

export const listRecentMonthKeys = (
  nowIso: string,
  count: number
): ReadonlyArray<string> => {
  const currentMonth = toArgentinaMonthKey(nowIso);
  const parts = currentMonth.split("-");
  let year = Number(parts[0] ?? "0");
  let month = Number(parts[1] ?? "0");
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    month < 1 ||
    month > 12
  ) {
    return [];
  }
  const out: Array<string> = [];
  for (let i = 0; i < count; i += 1) {
    out.push(`${String(year)}-${String(month).padStart(2, "0")}`);
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
  }
  return out;
};

export const resolveAllowedMonthSet = (
  periodKey: string | null,
  nowIso: string
): ReadonlySet<string> | null => {
  if (!periodKey) return null;
  if (periodKey === LAST_3_MONTHS_FILTER) {
    return new Set(listRecentMonthKeys(nowIso, 3));
  }
  return new Set([periodKey]);
};

export const formatShortDayKey = (dayKey: string): string => {
  const parts = dayKey.split("-");
  const monthIdx = Number(parts[1] ?? "0") - 1;
  const dayNum = Number(parts[2] ?? "0");
  const shortMonth =
    monthIdx >= 0 && monthIdx < 12
      ? (SPANISH_MONTHS_SHORT[monthIdx] ?? "")
      : "";
  if (dayNum > 0 && shortMonth) {
    return `${dayNum} ${shortMonth}`;
  }
  return dayKey;
};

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
  rollups: ReadonlyArray<SalesMonthlyRollup>,
  expenseRollups: ReadonlyArray<ExpensesMonthlyRollup> = [],
  purchaseRollups: ReadonlyArray<MaterialPurchasesMonthlyRollup> = []
): ReadonlyArray<string> => {
  const months = new Set<string>();
  for (const row of rollups) {
    if (row.monthKey.length === 7) {
      months.add(row.monthKey);
    }
  }
  for (const row of expenseRollups) {
    if (row.monthKey.length === 7) {
      months.add(row.monthKey);
    }
  }
  for (const row of purchaseRollups) {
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
    readonly allowedMonths?: ReadonlySet<string> | null;
    readonly includeVoided?: boolean;
  } = {}
): ReadonlyArray<SaleRecord> => {
  const channel = options.channel ?? "all";
  const monthKey = options.monthKey ?? null;
  const allowedMonths = options.allowedMonths ?? null;
  const includeVoided = options.includeVoided ?? true;

  return sales.filter((sale) => {
    if (!includeVoided && sale.status !== "active") return false;
    if (channel !== "all" && sale.channel !== channel) return false;
    const saleMonth = toArgentinaMonthKey(sale.soldAt);
    if (allowedMonths && !allowedMonths.has(saleMonth)) return false;
    if (!allowedMonths && monthKey && saleMonth !== monthKey) return false;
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
    if (sale.status !== "active" || !sale.designId) continue;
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
  monthKey: string | null = null,
  allowedMonths: ReadonlySet<string> | null = null
): number => {
  let units = 0;
  for (const row of rollups) {
    if (allowedMonths) {
      if (!allowedMonths.has(row.monthKey)) continue;
    } else if (monthKey && row.monthKey !== monthKey) {
      continue;
    }
    if (channel !== "all" && row.channel !== channel) continue;
    units += row.unitsSold;
  }
  return units;
};

const computeMarginPct = (
  profitMicros: number,
  revenueMicros: number
): number | null =>
  revenueMicros > 0
    ? Math.round((profitMicros / revenueMicros) * 1000) / 10
    : null;

const computeInStockSummary = (designs: ReadonlyArray<DesignWithRecipe>) => {
  let inStockUnits = 0;
  let inStockModelsCount = 0;
  let inStockValueMicros = 0;
  let localStockUnits = 0;
  let localStockModelsCount = 0;
  let localStockValueMicros = 0;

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
    const localQty = entry.design.localStockQty;
    if (localQty > 0) {
      localStockUnits += localQty;
      localStockModelsCount += 1;
      const localUnitVal =
        entry.design.wholesalePriceMicros ??
        entry.design.retailPriceMicros ??
        entry.unitCostMicros;
      localStockValueMicros += localQty * localUnitVal;
    }
  }
  return {
    inStockUnits,
    inStockModelsCount,
    inStockValueMicros,
    localStockUnits,
    localStockModelsCount,
    localStockValueMicros,
  };
};

export interface RollupOverviewExtras {
  readonly allowedMonths?: ReadonlySet<string> | null;
  readonly expensesMonthlyRollups?: ReadonlyArray<ExpensesMonthlyRollup>;
  readonly materialPurchasesMonthlyRollups?: ReadonlyArray<MaterialPurchasesMonthlyRollup>;
}

export const computeSalesOverviewFromRollups = (
  designs: ReadonlyArray<DesignWithRecipe>,
  rollups: ReadonlyArray<SalesMonthlyRollup>,
  monthKey: string | null = null,
  extras: RollupOverviewExtras = {}
): SalesOverviewSummary => {
  const {
    inStockUnits,
    inStockModelsCount,
    inStockValueMicros,
    localStockUnits,
    localStockModelsCount,
    localStockValueMicros,
  } = computeInStockSummary(designs);

  const allowedMonths = extras.allowedMonths ?? null;
  const matchesMonth = (mk: string): boolean => {
    if (allowedMonths) return allowedMonths.has(mk);
    if (monthKey) return mk === monthKey;
    return true;
  };

  let soldUnits = 0;
  let soldCount = 0;
  let soldRevenueMicros = 0;
  let soldCostMicros = 0;
  let directUnits = 0;
  let directRevenueMicros = 0;
  let directCostMicros = 0;
  let wholesaleUnits = 0;
  let wholesaleRevenueMicros = 0;
  let wholesaleCostMicros = 0;

  for (const row of rollups) {
    if (!matchesMonth(row.monthKey)) continue;
    soldCount += row.saleCount;
    soldUnits += row.unitsSold;
    soldRevenueMicros += row.revenueMicros;
    soldCostMicros += row.costMicros;
    if (row.channel === "direct") {
      directUnits += row.unitsSold;
      directRevenueMicros += row.revenueMicros;
      directCostMicros += row.costMicros;
    } else {
      wholesaleUnits += row.unitsSold;
      wholesaleRevenueMicros += row.revenueMicros;
      wholesaleCostMicros += row.costMicros;
    }
  }

  let extraExpensesMicros = 0;
  for (const row of extras.expensesMonthlyRollups ?? []) {
    if (!matchesMonth(row.monthKey)) continue;
    extraExpensesMicros += row.totalAmountMicros;
  }

  let materialPurchasesMicros = 0;
  for (const row of extras.materialPurchasesMonthlyRollups ?? []) {
    if (!matchesMonth(row.monthKey)) continue;
    materialPurchasesMicros += row.totalCostMicros;
  }

  const soldProfitMicros = soldRevenueMicros - soldCostMicros;
  const netProfitMicros = soldProfitMicros - extraExpensesMicros;
  const cashBalanceMicros =
    soldRevenueMicros - materialPurchasesMicros - extraExpensesMicros;
  const directProfitMicros = directRevenueMicros - directCostMicros;
  const wholesaleProfitMicros = wholesaleRevenueMicros - wholesaleCostMicros;

  return {
    inStockUnits,
    inStockModelsCount,
    inStockValueMicros,
    localStockUnits,
    localStockModelsCount,
    localStockValueMicros,
    soldUnits,
    soldCount,
    soldRevenueMicros,
    soldCostMicros,
    soldProfitMicros,
    grossMarginPct: computeMarginPct(soldProfitMicros, soldRevenueMicros),
    extraExpensesMicros,
    netProfitMicros,
    netMarginPct: computeMarginPct(netProfitMicros, soldRevenueMicros),
    materialPurchasesMicros,
    cashBalanceMicros,
    directUnits,
    directRevenueMicros,
    directCostMicros,
    directProfitMicros,
    directMarginPct: computeMarginPct(directProfitMicros, directRevenueMicros),
    wholesaleUnits,
    wholesaleRevenueMicros,
    wholesaleCostMicros,
    wholesaleProfitMicros,
    wholesaleMarginPct: computeMarginPct(
      wholesaleProfitMicros,
      wholesaleRevenueMicros
    ),
  };
};

export interface CumulativeProfitCurveOptions {
  readonly expectedTotalNetMicros?: number;
  readonly fallbackPeriodKey?: string | null;
  readonly hasActivity?: boolean;
}

const buildEmptyCurveFallback = (
  options: CumulativeProfitCurveOptions
): ReadonlyArray<CumulativeProfitPoint> => {
  if (!options.hasActivity || options.expectedTotalNetMicros === undefined) {
    return [];
  }
  const periodKey = options.fallbackPeriodKey ?? "periodo";
  const shortLabel =
    options.fallbackPeriodKey && options.fallbackPeriodKey.length === 7
      ? formatShortDayKey(`${options.fallbackPeriodKey}-01`)
      : "Período";
  return [
    {
      dayKey: periodKey,
      shortLabel,
      dayProfitMicros: options.expectedTotalNetMicros,
      cumulativeProfitMicros: options.expectedTotalNetMicros,
    },
  ];
};

export const computeCumulativeProfitCurve = (
  dailyPoints: ReadonlyArray<SalesDailyProfitPoint>,
  allowedMonths: ReadonlySet<string> | null = null,
  dailyExpenses: ReadonlyArray<ExpensesDailyPoint> = [],
  options: CumulativeProfitCurveOptions = {}
): ReadonlyArray<CumulativeProfitPoint> => {
  const byDay = new Map<string, number>();

  for (const pt of dailyPoints) {
    if (allowedMonths && !allowedMonths.has(pt.monthKey)) continue;
    const salesProfit =
      pt.directRevenueMicros -
      pt.directCostMicros +
      (pt.wholesaleRevenueMicros - pt.wholesaleCostMicros);
    byDay.set(pt.dayKey, (byDay.get(pt.dayKey) ?? 0) + salesProfit);
  }

  for (const exp of dailyExpenses) {
    if (allowedMonths && !allowedMonths.has(exp.monthKey)) continue;
    byDay.set(exp.dayKey, (byDay.get(exp.dayKey) ?? 0) - exp.totalAmountMicros);
  }

  const sortedDays = [...byDay.keys()].toSorted((a, b) => a.localeCompare(b));
  if (sortedDays.length === 0) {
    return buildEmptyCurveFallback(options);
  }

  let windowSum = 0;
  for (const dayKey of sortedDays) {
    windowSum += byDay.get(dayKey) ?? 0;
  }
  const priorOffset =
    options.expectedTotalNetMicros === undefined
      ? 0
      : options.expectedTotalNetMicros - windowSum;

  let running = priorOffset;
  return sortedDays.map((dayKey) => {
    const dayProfitMicros = byDay.get(dayKey) ?? 0;
    running += dayProfitMicros;
    return {
      dayKey,
      shortLabel: formatShortDayKey(dayKey),
      dayProfitMicros,
      cumulativeProfitMicros: running,
    };
  });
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
