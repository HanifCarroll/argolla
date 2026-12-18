import { Option } from "effect";

import {
  DESIGN_CATEGORIES,
  formatDesignCategoryLabel,
  formatUnitShort,
  type DesignWithRecipe,
  type Material,
  type MaterialCategory,
} from "../domain/types.ts";
import { normalizeSearchText, type MaterialGroupMode } from "./model.ts";

export interface MaterialGroup {
  readonly key: string;
  readonly label: string;
  readonly items: ReadonlyArray<Material>;
  readonly lowStockCount: number;
}

export interface DesignShelf {
  readonly category: string;
  readonly label: string;
  readonly items: ReadonlyArray<DesignWithRecipe>;
}

type MaterialDrawerKey =
  | "chains"
  | "pearls_beads"
  | "clasps_findings"
  | "wire"
  | "charms"
  | "packaging"
  | "other";

const MATERIAL_DRAWER_ORDER: ReadonlyArray<MaterialDrawerKey> = [
  "chains",
  "pearls_beads",
  "clasps_findings",
  "wire",
  "charms",
  "packaging",
  "other",
];

const MATERIAL_DRAWER_LABELS: Readonly<Record<MaterialDrawerKey, string>> = {
  chains: "Cadenas",
  pearls_beads: "Perlas y cuentas",
  clasps_findings: "Broches y argollas",
  wire: "Alambre y tanza",
  charms: "Dijes",
  packaging: "Packaging",
  other: "Otros",
};

const CATEGORY_TO_DRAWER: Readonly<
  Record<MaterialCategory, MaterialDrawerKey>
> = {
  chain: "chains",
  pearl: "pearls_beads",
  bead: "pearls_beads",
  clasp: "clasps_findings",
  finding: "clasps_findings",
  wire: "wire",
  charm: "charms",
  packaging: "packaging",
  other: "other",
};

export const isMaterialLowStock = (material: Material): boolean =>
  material.stockQtyMillis <= material.lowStockThresholdMillis;

export const countLowStockMaterials = (
  materials: ReadonlyArray<Material>
): number => materials.filter(isMaterialLowStock).length;

export const formatMaterialDrawerLabel = (category: MaterialCategory): string =>
  MATERIAL_DRAWER_LABELS[CATEGORY_TO_DRAWER[category]];

export const filterMaterials = (
  materials: ReadonlyArray<Material>,
  query: string,
  mode: MaterialGroupMode
): ReadonlyArray<Material> => {
  const normalized = normalizeSearchText(query);
  const tokens =
    normalized.length === 0
      ? []
      : normalized.split(/\s+/u).filter((token) => token.length > 0);

  return materials.filter((material) => {
    if (mode === "low_stock" && !isMaterialLowStock(material)) {
      return false;
    }
    if (tokens.length === 0) return true;
    const haystack = normalizeSearchText(
      `${material.name} ${material.supplierName} ${material.supplierCode} ${formatUnitShort(material.unit)} ${formatMaterialDrawerLabel(material.category)} ${material.notes}`
    );
    return tokens.every((token) => haystack.includes(token));
  });
};

const groupMaterialsByCategory = (
  materials: ReadonlyArray<Material>
): ReadonlyArray<MaterialGroup> => {
  const buckets = new Map<MaterialDrawerKey, Array<Material>>();
  for (const material of materials) {
    const key = CATEGORY_TO_DRAWER[material.category];
    const list = buckets.get(key);
    if (list) {
      list.push(material);
    } else {
      buckets.set(key, [material]);
    }
  }

  const groups: Array<MaterialGroup> = [];
  for (const key of MATERIAL_DRAWER_ORDER) {
    const items = buckets.get(key);
    if (items && items.length > 0) {
      groups.push({
        key,
        label: MATERIAL_DRAWER_LABELS[key],
        items,
        lowStockCount: countLowStockMaterials(items),
      });
    }
  }
  return groups;
};

const UNASSIGNED_SUPPLIER_KEY = "__no_supplier__";

const groupMaterialsBySupplier = (
  materials: ReadonlyArray<Material>,
  suppliers: ReadonlyArray<string>
): ReadonlyArray<MaterialGroup> => {
  const canonicalByLower = new Map<string, string>();
  for (const name of suppliers) {
    const trimmed = name.trim();
    if (trimmed.length > 0) {
      canonicalByLower.set(trimmed.toLowerCase(), trimmed);
    }
  }

  const buckets = new Map<string, { label: string; items: Array<Material> }>();
  for (const material of materials) {
    const trimmed = material.supplierName.trim();
    const isUnassigned = trimmed.length === 0;
    const canonical = isUnassigned
      ? "Sin local"
      : (canonicalByLower.get(trimmed.toLowerCase()) ?? trimmed);
    const key = isUnassigned
      ? UNASSIGNED_SUPPLIER_KEY
      : canonical.toLowerCase();
    const existing = buckets.get(key);
    if (existing) {
      existing.items.push(material);
    } else {
      buckets.set(key, { label: canonical, items: [material] });
    }
  }

  const orderedKeys: Array<string> = [];
  const seen = new Set<string>();
  for (const name of suppliers) {
    const key = name.trim().toLowerCase();
    if (key.length > 0 && buckets.has(key) && !seen.has(key)) {
      orderedKeys.push(key);
      seen.add(key);
    }
  }

  const remainingKeys = [...buckets.keys()]
    .filter((key) => !seen.has(key) && key !== UNASSIGNED_SUPPLIER_KEY)
    .toSorted((a, b) => {
      const labelA = buckets.get(a)?.label ?? a;
      const labelB = buckets.get(b)?.label ?? b;
      return labelA.localeCompare(labelB, "es");
    });
  for (const key of remainingKeys) {
    orderedKeys.push(key);
  }
  if (buckets.has(UNASSIGNED_SUPPLIER_KEY)) {
    orderedKeys.push(UNASSIGNED_SUPPLIER_KEY);
  }

  const groups: Array<MaterialGroup> = [];
  for (const key of orderedKeys) {
    const bucket = buckets.get(key);
    if (bucket && bucket.items.length > 0) {
      groups.push({
        key,
        label: bucket.label,
        items: bucket.items,
        lowStockCount: countLowStockMaterials(bucket.items),
      });
    }
  }
  return groups;
};

const groupMaterialsForLowStock = (
  materials: ReadonlyArray<Material>
): ReadonlyArray<MaterialGroup> =>
  materials.length === 0
    ? []
    : [
        {
          key: "low_stock",
          label: "Stock bajo",
          items: materials,
          lowStockCount: materials.length,
        },
      ];

const MATERIAL_GROUPERS: Readonly<
  Record<
    MaterialGroupMode,
    (
      materials: ReadonlyArray<Material>,
      suppliers: ReadonlyArray<string>
    ) => ReadonlyArray<MaterialGroup>
  >
> = {
  category: (materials) => groupMaterialsByCategory(materials),
  supplier: (materials, suppliers) =>
    groupMaterialsBySupplier(materials, suppliers),
  low_stock: (materials) => groupMaterialsForLowStock(materials),
};

export const groupMaterials = (
  materials: ReadonlyArray<Material>,
  mode: MaterialGroupMode,
  suppliers: ReadonlyArray<string>
): ReadonlyArray<MaterialGroup> =>
  MATERIAL_GROUPERS[mode](materials, suppliers);

export const materialGroupStateKey = (
  mode: MaterialGroupMode,
  groupKey: string
): string => `${mode}:${groupKey}`;

export const isMaterialGroupExpanded = (params: {
  readonly mode: MaterialGroupMode;
  readonly groupKey: string;
  readonly index: number;
  readonly searchQuery: string;
  readonly openOverrides: Readonly<Record<string, boolean>>;
  readonly expandedMaterialId: Option.Option<string>;
  readonly items: ReadonlyArray<Material>;
}): boolean => {
  if (params.mode === "low_stock" || params.searchQuery.trim().length > 0) {
    return true;
  }
  if (Option.isSome(params.expandedMaterialId)) {
    const expandedId = params.expandedMaterialId.value;
    if (params.items.some((item) => item.id === expandedId)) {
      return true;
    }
  }
  const stateKey = materialGroupStateKey(params.mode, params.groupKey);
  const override = params.openOverrides[stateKey];
  if (override !== undefined) {
    return override;
  }
  return params.index < 2;
};

const DESIGN_SHELF_LABELS: Readonly<Record<string, string>> = {
  necklace: "Collares",
  bracelet: "Pulseras",
  earrings: "Aros",
  ring: "Anillos",
  anklet: "Tobilleras",
  charm: "Dijes",
  other: "Otros",
};

export const formatDesignShelfLabel = (category: string): string =>
  DESIGN_SHELF_LABELS[category] ?? category;

export const filterDesigns = (
  designs: ReadonlyArray<DesignWithRecipe>,
  query: string,
  materialsById: ReadonlyMap<string, Material>
): ReadonlyArray<DesignWithRecipe> => {
  const normalized = normalizeSearchText(query);
  if (normalized.length === 0) return designs;
  const tokens = normalized.split(/\s+/u).filter((token) => token.length > 0);
  if (tokens.length === 0) return designs;

  return designs.filter((entry) => {
    const recipeMaterialNames = entry.recipe
      .map((line) => materialsById.get(line.materialId)?.name ?? "")
      .join(" ");
    const haystack = normalizeSearchText(
      `${entry.design.name} ${entry.design.sku} ${formatDesignCategoryLabel(entry.design.category)} ${formatDesignShelfLabel(entry.design.category)} ${entry.design.notes} ${recipeMaterialNames}`
    );
    return tokens.every((token) => haystack.includes(token));
  });
};

const MAIN_DESIGN_CATEGORY_ORDER = DESIGN_CATEGORIES.filter(
  (category) => category !== "other"
);

export const groupDesignsByCategory = (
  designs: ReadonlyArray<DesignWithRecipe>,
  customDesignTypes: ReadonlyArray<string>
): ReadonlyArray<DesignShelf> => {
  const buckets = new Map<string, Array<DesignWithRecipe>>();
  for (const entry of designs) {
    const list = buckets.get(entry.design.category);
    if (list) {
      list.push(entry);
    } else {
      buckets.set(entry.design.category, [entry]);
    }
  }

  const orderedCategories: Array<string> = [];
  const seen = new Set<string>();
  const addIfPresent = (category: string) => {
    if (buckets.has(category) && !seen.has(category)) {
      orderedCategories.push(category);
      seen.add(category);
    }
  };

  for (const category of MAIN_DESIGN_CATEGORY_ORDER) {
    addIfPresent(category);
  }
  for (const custom of customDesignTypes) {
    addIfPresent(custom);
  }

  const remaining = [...buckets.keys()]
    .filter((category) => !seen.has(category) && category !== "other")
    .toSorted((a, b) =>
      formatDesignShelfLabel(a).localeCompare(formatDesignShelfLabel(b), "es")
    );
  for (const category of remaining) {
    addIfPresent(category);
  }
  addIfPresent("other");

  const shelves: Array<DesignShelf> = [];
  for (const category of orderedCategories) {
    const items = buckets.get(category);
    if (items && items.length > 0) {
      shelves.push({
        category,
        label: formatDesignShelfLabel(category),
        items,
      });
    }
  }
  return shelves;
};

export const getDesignCardPriceMicros = (entry: DesignWithRecipe): number =>
  entry.design.retailPriceMicros ??
  entry.design.wholesalePriceMicros ??
  entry.unitCostMicros;
