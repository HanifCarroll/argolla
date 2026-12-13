import {
  computeLineCostMicros,
  type Material,
  type MaterialUnit,
} from "./types.ts";

export interface VisionScoreInputLine {
  readonly materialId: string | null;
  readonly materialName: string;
  readonly unit: MaterialUnit;
  readonly estimatedQtyMillis: number;
  readonly actualQtyMillis: number;
}

export interface VisionAccuracyScore {
  readonly exactMatchPct: number | null;
  readonly mapePct: number | null;
  readonly recallPct: number | null;
  readonly precisionPct: number | null;
  readonly estimatedCostMicros: number;
  readonly actualCostMicros: number;
}

const roundOneDecimal = (value: number): number => Math.round(value * 10) / 10;

const isExactLineMatch = (line: VisionScoreInputLine): boolean => {
  if (line.actualQtyMillis === line.estimatedQtyMillis) {
    return true;
  }
  if (line.unit === "pcs") {
    return false;
  }
  if (line.actualQtyMillis <= 0) {
    return false;
  }
  const relDiff =
    Math.abs(line.estimatedQtyMillis - line.actualQtyMillis) /
    line.actualQtyMillis;
  return relDiff <= 0.05;
};

export function scoreVisionBenchmark(
  lines: ReadonlyArray<VisionScoreInputLine>,
  materialsById: ReadonlyMap<string, Material>
): VisionAccuracyScore {
  let estimatedCostMicros = 0;
  let actualCostMicros = 0;

  let actualPositiveCount = 0;
  let estimatedPositiveCount = 0;
  let truePositiveCount = 0;
  let exactMatches = 0;

  const apeValues: Array<number> = [];

  for (const line of lines) {
    const material = line.materialId
      ? materialsById.get(line.materialId)
      : undefined;
    const unitCostMicros = material ? material.currentUnitCostMicros : 0;

    estimatedCostMicros += computeLineCostMicros(
      Math.max(0, line.estimatedQtyMillis),
      unitCostMicros
    );
    actualCostMicros += computeLineCostMicros(
      Math.max(0, line.actualQtyMillis),
      unitCostMicros
    );

    const hasActual = line.actualQtyMillis > 0;
    const hasEstimate = line.estimatedQtyMillis > 0;

    if (hasActual) {
      actualPositiveCount += 1;
      if (isExactLineMatch(line)) {
        exactMatches += 1;
      }
      const ape =
        Math.abs(line.estimatedQtyMillis - line.actualQtyMillis) /
        line.actualQtyMillis;
      apeValues.push(ape * 100);
    }

    if (hasEstimate) {
      estimatedPositiveCount += 1;
    }

    if (hasActual && hasEstimate) {
      truePositiveCount += 1;
    }
  }

  const exactMatchPct =
    actualPositiveCount > 0
      ? roundOneDecimal((exactMatches / actualPositiveCount) * 100)
      : null;

  const mapePct =
    apeValues.length > 0
      ? roundOneDecimal(
          apeValues.reduce((sum, val) => sum + val, 0) / apeValues.length
        )
      : null;

  const recallPct =
    actualPositiveCount > 0
      ? roundOneDecimal((truePositiveCount / actualPositiveCount) * 100)
      : null;

  const precisionPct =
    estimatedPositiveCount > 0
      ? roundOneDecimal((truePositiveCount / estimatedPositiveCount) * 100)
      : null;

  return {
    exactMatchPct,
    mapePct,
    recallPct,
    precisionPct,
    estimatedCostMicros,
    actualCostMicros,
  };
}
