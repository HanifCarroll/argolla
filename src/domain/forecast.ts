import { COPY_FALLBACKS } from "../copy/esAr.ts";
import {
  computeLineCostMicros,
  type BatchPlanResult,
  type BatchShortfall,
  type Design,
  type DesignForecast,
  type DesignLineBreakdown,
  type Material,
  type RecipeLine,
} from "./types.ts";

export interface BatchTarget {
  readonly designId: string;
  readonly desiredQty: number;
}

export function computeDesignForecast(
  design: Design,
  recipeLines: ReadonlyArray<RecipeLine>,
  materialsById: ReadonlyMap<string, Material>,
  coverPhotoUrl: string | null = null
): DesignForecast {
  if (recipeLines.length === 0) {
    return {
      designId: design.id,
      designName: design.name,
      sku: design.sku,
      category: design.category,
      coverPhotoUrl,
      recipeLineCount: 0,
      canBuild: 0,
      finishedStockQty: design.finishedStockQty,
      localStockQty: design.localStockQty,
      unitCostMicros: 0,
      wholesalePriceMicros: design.wholesalePriceMicros,
      retailPriceMicros: design.retailPriceMicros,
      wholesaleMarginPct: null,
      grossMarginPct: null,
      bottleneckMaterialNames: [],
      lines: [],
    };
  }

  let minBuildable = Number.POSITIVE_INFINITY;
  let unitCostMicros = 0;

  const rawLines = recipeLines.map((line) => {
    const material = materialsById.get(line.materialId);
    if (!material) {
      return {
        materialId: line.materialId,
        materialName: COPY_FALLBACKS.missingMaterial,
        supplierName: COPY_FALLBACKS.unknownSupplier,
        supplierCode: "",
        unit: "pcs" as const,
        qtyPerUnitMillis: line.qtyPerUnitMillis,
        stockQtyMillis: 0,
        unitCostMicros: 0,
        lineCostMicros: 0,
        maxUnitsFromMaterial: 0,
      };
    }

    const maxUnits =
      line.qtyPerUnitMillis > 0
        ? Math.floor(material.stockQtyMillis / line.qtyPerUnitMillis)
        : 0;
    const lineCost = computeLineCostMicros(
      line.qtyPerUnitMillis,
      material.currentUnitCostMicros
    );

    if (maxUnits < minBuildable) {
      minBuildable = maxUnits;
    }
    unitCostMicros += lineCost;

    return {
      materialId: material.id,
      materialName: material.name,
      supplierName: material.supplierName,
      supplierCode: material.supplierCode,
      unit: material.unit,
      qtyPerUnitMillis: line.qtyPerUnitMillis,
      stockQtyMillis: material.stockQtyMillis,
      unitCostMicros: material.currentUnitCostMicros,
      lineCostMicros: lineCost,
      maxUnitsFromMaterial: maxUnits,
    };
  });

  const canBuild = Number.isFinite(minBuildable) ? minBuildable : 0;

  const lines: Array<DesignLineBreakdown> = rawLines.map((entry) => ({
    ...entry,
    isBottleneck: entry.maxUnitsFromMaterial === canBuild,
  }));

  const bottleneckMaterialNames = lines
    .filter((line) => line.isBottleneck)
    .map((line) => line.materialName);

  const { wholesalePriceMicros, retailPriceMicros } = design;
  const computeMarginPct = (priceMicros: number | null): number | null =>
    priceMicros !== null && priceMicros > 0
      ? Math.round(((priceMicros - unitCostMicros) / priceMicros) * 1000) / 10
      : null;
  const wholesaleMarginPct = computeMarginPct(wholesalePriceMicros);
  const grossMarginPct = computeMarginPct(retailPriceMicros);

  return {
    designId: design.id,
    designName: design.name,
    sku: design.sku,
    category: design.category,
    coverPhotoUrl,
    recipeLineCount: lines.length,
    canBuild,
    finishedStockQty: design.finishedStockQty,
    localStockQty: design.localStockQty,
    unitCostMicros,
    wholesalePriceMicros,
    retailPriceMicros,
    wholesaleMarginPct,
    grossMarginPct,
    bottleneckMaterialNames,
    lines,
  };
}

export function computeBatchPlan(
  targets: ReadonlyArray<BatchTarget>,
  recipesByDesignId: ReadonlyMap<string, ReadonlyArray<RecipeLine>>,
  materialsById: ReadonlyMap<string, Material>
): BatchPlanResult {
  const requiredByMaterial = new Map<string, number>();

  for (const target of targets) {
    if (target.desiredQty <= 0) continue;
    const qty = Math.floor(target.desiredQty);
    const recipe = recipesByDesignId.get(target.designId) ?? [];
    for (const line of recipe) {
      const prev = requiredByMaterial.get(line.materialId) ?? 0;
      requiredByMaterial.set(
        line.materialId,
        prev + line.qtyPerUnitMillis * qty
      );
    }
  }

  let totalBuildCostMicros = 0;
  let totalEstimatedRestockCostMicros = 0;
  const shortfalls: Array<BatchShortfall> = [];

  for (const [materialId, requiredMillis] of requiredByMaterial.entries()) {
    const material = materialsById.get(materialId);
    const availableMillis = material ? material.stockQtyMillis : 0;
    const unitCostMicros = material ? material.currentUnitCostMicros : 0;

    totalBuildCostMicros += computeLineCostMicros(
      requiredMillis,
      unitCostMicros
    );

    if (requiredMillis > availableMillis) {
      const deficitMillis = requiredMillis - availableMillis;
      const estimatedRestockCostMicros = computeLineCostMicros(
        deficitMillis,
        unitCostMicros
      );
      totalEstimatedRestockCostMicros += estimatedRestockCostMicros;

      shortfalls.push({
        materialId,
        materialName: material ? material.name : COPY_FALLBACKS.missingMaterial,
        supplierName: material
          ? material.supplierName
          : COPY_FALLBACKS.unknownSupplier,
        supplierCode: material ? material.supplierCode : "",
        unit: material ? material.unit : "pcs",
        requiredMillis,
        availableMillis,
        deficitMillis,
        estimatedRestockCostMicros,
      });
    }
  }

  shortfalls.sort((a, b) => {
    const supplierCmp = a.supplierName.localeCompare(b.supplierName);
    if (supplierCmp !== 0) return supplierCmp;
    return a.materialName.localeCompare(b.materialName);
  });

  return {
    canFulfillAll: shortfalls.length === 0,
    totalBuildCostMicros,
    totalEstimatedRestockCostMicros,
    shortfalls,
  };
}
