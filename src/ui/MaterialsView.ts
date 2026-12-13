import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";
import { Option } from "effect";

import {
  MATERIAL_CATEGORIES,
  formatMoneyMicros,
  formatQtyWithUnit,
  formatUnitShort,
  toCostMicros,
  type Material,
  type MaterialCategory,
  type StockMovementKind,
} from "../domain/types.ts";
import {
  AppMessage,
  computeMaterialUnitCostMicros,
  parsePositiveDecimal,
  type AppModel,
} from "./model.ts";
import { renderSelectOptions } from "./shared.ts";

const CATEGORY_LABELS: Record<MaterialCategory, string> = {
  chain: "Cadena",
  pearl: "Perla",
  bead: "Mostacilla / cuenta",
  clasp: "Broche",
  finding: "Fornitura / argolla",
  wire: "Alambre / tanza",
  charm: "Dije",
  packaging: "Packaging",
  other: "Otro",
};

const UNIT_OPTIONS = [
  { value: "pcs", label: "Unidades (perlas, broches, dijes)" },
  { value: "cm", label: "Centímetros (cadenas, alambre)" },
  { value: "g", label: "Gramos (mostacillas, por peso)" },
] as const;

const MOVEMENT_LABELS: Record<StockMovementKind, string> = {
  initial: "Stock inicial",
  purchase: "Compra",
  adjustment: "Ajuste manual",
  build: "Usado en pieza",
  build_void: "Devuelto (Deshecho)",
};

const renderNewMaterialForm = (h: Html.H<AppMessage>, model: AppModel) => {
  const f = model.materialForm;
  if (!f.open) return null;

  const unitLabel = formatUnitShort(f.unit);
  const previewUnitCost = computeMaterialUnitCostMicros(f);
  const previewQty = parsePositiveDecimal(f.stockQty);
  const showUnitPreview =
    f.costInputMode === "total" &&
    f.packTotalCost.trim().length > 0 &&
    Option.isSome(previewQty) &&
    Option.isSome(previewUnitCost);

  return h.section
    .class(
      "space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-xs sm:p-5"
    )
    .children(
      h.h2.class("text-base font-semibold").children("Agregar insumo"),
      h.div.class("grid gap-3.5 sm:grid-cols-2").children(
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("¿Qué es?"),
          Input(h, {
            props: { value: f.name, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewMaterialField({ field: "name", value }),
          })
            .attr("placeholder", "Ej: Perla de río 6 mm")
            .class(
              "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Tipo"),
          h.select
            .on("change", ({ value }) =>
              AppMessage.UpdatedNewMaterialField({ field: "category", value })
            )
            .class(
              "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
            )
            .children(
              ...renderSelectOptions(
                h,
                MATERIAL_CATEGORIES.map((c) => ({
                  value: c,
                  label: CATEGORY_LABELS[c],
                })),
                f.category
              )
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("¿Dónde lo comprás?"),
          Input(h, {
            props: { value: f.supplierName, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewMaterialField({
                field: "supplierName",
                value,
              }),
          })
            .attr("placeholder", "Ej: Local de Once")
            .class(
              "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Código del local (opcional)"),
          Input(h, {
            props: { value: f.supplierCode, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewMaterialField({
                field: "supplierCode",
                value,
              }),
          })
            .attr("placeholder", "Ej: PRL-06-BL")
            .class(
              "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("¿Cómo se mide?"),
          h.select
            .on("change", ({ value }) =>
              AppMessage.UpdatedNewMaterialField({ field: "unit", value })
            )
            .class(
              "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
            )
            .children(...renderSelectOptions(h, UNIT_OPTIONS, f.unit))
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children(`¿Cuánto tenés ahora? (${unitLabel})`),
          Input(h, {
            props: { value: f.stockQty, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewMaterialField({ field: "stockQty", value }),
          })
            .attr("type", "number")
            .attr("step", "any")
            .attr("min", "0")
            .attr("placeholder", "Ej: 100")
            .class(
              "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base tabular-nums"
            )
        ),
        h.div.class("space-y-1.5 sm:col-span-2").children(
          h.div
            .class("flex flex-wrap items-center justify-between gap-2")
            .children(
              h.span
                .class("text-xs font-medium")
                .children("¿Cuánto te salió? (en pesos)"),
              h.div
                .class(
                  "inline-flex rounded-xl border border-border bg-muted p-0.5 text-xs"
                )
                .children(
                  Button(h, {
                    props: { disabled: model.busy },
                    onPress: AppMessage.SetMaterialCostMode({ mode: "total" }),
                  })
                    .class(
                      `min-h-8 rounded-lg px-2.5 font-semibold ${
                        f.costInputMode === "total"
                          ? "bg-surface text-foreground shadow-xs"
                          : "text-muted-foreground"
                      }`
                    )
                    .children("Total que pagué ($)"),
                  Button(h, {
                    props: { disabled: model.busy },
                    onPress: AppMessage.SetMaterialCostMode({ mode: "unit" }),
                  })
                    .class(
                      `min-h-8 rounded-lg px-2.5 font-semibold ${
                        f.costInputMode === "unit"
                          ? "bg-surface text-foreground shadow-xs"
                          : "text-muted-foreground"
                      }`
                    )
                    .children(`Precio por 1 ${unitLabel}`)
                )
            ),
          f.costInputMode === "total"
            ? Input(h, {
                props: { value: f.packTotalCost, disabled: model.busy },
                onUpdate: ({ value }) =>
                  AppMessage.UpdatedNewMaterialField({
                    field: "packTotalCost",
                    value,
                  }),
              })
                .attr("type", "number")
                .attr("step", "any")
                .attr("min", "0")
                .attr("placeholder", "Ej: 14000 por la bolsa o tira entera")
                .class(
                  "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base tabular-nums"
                )
            : Input(h, {
                props: { value: f.unitCost, disabled: model.busy },
                onUpdate: ({ value }) =>
                  AppMessage.UpdatedNewMaterialField({
                    field: "unitCost",
                    value,
                  }),
              })
                .attr("type", "number")
                .attr("step", "any")
                .attr("min", "0")
                .attr("placeholder", `Ej: 140 por ${unitLabel}`)
                .class(
                  "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base tabular-nums"
                ),
          showUnitPreview && Option.isSome(previewUnitCost)
            ? h.p
                .class("text-xs font-medium text-success tabular-nums")
                .children(
                  `= ${formatMoneyMicros(previewUnitCost.value)} por ${unitLabel}`
                )
            : null
        ),
        h.label
          .class("block space-y-1 text-xs font-medium sm:col-span-2")
          .children(
            h.span.children(`Marcar stock bajo cuando queden (${unitLabel})`),
            Input(h, {
              props: { value: f.lowStockThreshold, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedNewMaterialField({
                  field: "lowStockThreshold",
                  value,
                }),
            })
              .attr("type", "number")
              .attr("step", "any")
              .attr("min", "0")
              .class(
                "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base tabular-nums"
              )
          )
      ),
      h.div.class("flex items-center justify-end gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ToggledNewMaterialForm(),
        })
          .class(
            "min-h-11 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
          )
          .children("Cancelar"),
        Button(h, {
          props: { disabled: model.busy, focusableWhenDisabled: true },
          onPress: AppMessage.SubmittedNewMaterial(),
        })
          .class(
            "min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-95"
          )
          .children("Guardar insumo")
      )
    );
};

const renderMaterialCard = (
  h: Html.H<AppMessage>,
  m: Material,
  model: AppModel
) => {
  const isLow = m.stockQtyMillis <= m.lowStockThresholdMillis;
  const isPurchasing = model.purchaseForm.materialId === m.id;
  const isAdjusting = model.adjustmentForm.materialId === m.id;
  const isHistoryOpen = model.expandedHistoryMaterialId === m.id;
  const unitLabel = formatUnitShort(m.unit);

  const purchaseQty = parsePositiveDecimal(model.purchaseForm.quantity);
  const purchaseTotal = parsePositiveDecimal(model.purchaseForm.totalCost);
  const purchaseUnitCostPreview =
    Option.isSome(purchaseQty) && Option.isSome(purchaseTotal)
      ? formatMoneyMicros(toCostMicros(purchaseTotal.value / purchaseQty.value))
      : null;

  return h.article
    .class(
      "space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-xs"
    )
    .children(
      h.div
        .class("flex items-start justify-between gap-3")
        .children(
          h.div
            .class("min-w-0 space-y-1")
            .children(
              h.div
                .class("flex flex-wrap items-center gap-2")
                .children(
                  h.h3.class("text-base font-semibold").children(m.name),
                  h.span
                    .class(
                      "rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                    )
                    .children(CATEGORY_LABELS[m.category])
                ),
              h.div
                .class(
                  "flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
                )
                .children(
                  h.span.children(m.supplierName),
                  m.supplierCode
                    ? h.span
                        .class(
                          "rounded-md bg-accent px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground"
                        )
                        .children(`Cód: ${m.supplierCode}`)
                    : null
                )
            ),
          h.div
            .class("shrink-0 text-right")
            .children(
              h.p
                .class(
                  `text-base font-bold tabular-nums ${isLow ? "text-warning" : ""}`
                )
                .children(formatQtyWithUnit(m.stockQtyMillis, m.unit)),
              h.p
                .class("text-xs text-muted-foreground tabular-nums")
                .children(
                  `${formatMoneyMicros(m.currentUnitCostMicros)} / ${unitLabel}`
                )
            )
        ),

      h.div.class("flex flex-wrap gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: isPurchasing
            ? AppMessage.ClosedPurchaseForm()
            : AppMessage.OpenedPurchaseForm({
                materialId: m.id,
                supplierName: m.supplierName,
              }),
        })
          .class(
            "min-h-10 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold hover:opacity-90"
          )
          .children(isPurchasing ? "Cancelar" : "+ Compré más"),

        Button(h, {
          props: { disabled: model.busy },
          onPress: isAdjusting
            ? AppMessage.ClosedAdjustmentForm()
            : AppMessage.OpenedAdjustmentForm({ materialId: m.id }),
        })
          .class(
            "min-h-10 rounded-xl border border-border px-3.5 py-2 text-xs font-semibold hover:bg-muted"
          )
          .children(isAdjusting ? "Cancelar" : "Corregir stock"),

        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.RequestedToggleHistory({ materialId: m.id }),
        })
          .class(
            "min-h-10 rounded-xl border border-border px-3.5 py-2 text-xs font-semibold hover:bg-muted"
          )
          .children(isHistoryOpen ? "Ocultar historial" : "Historial")
      ),

      isPurchasing
        ? h.div
            .class(
              "space-y-3 rounded-xl border border-border bg-muted/50 p-3.5 text-xs"
            )
            .children(
              h.p
                .class("text-sm font-semibold")
                .children("Compré más de este insumo"),
              h.div.class("grid gap-2.5 sm:grid-cols-3").children(
                h.label.class("block space-y-1").children(
                  h.span.children(`¿Cuántos (${unitLabel})?`),
                  Input(h, {
                    props: {
                      value: model.purchaseForm.quantity,
                      disabled: model.busy,
                    },
                    onUpdate: ({ value }) =>
                      AppMessage.UpdatedPurchaseField({
                        field: "quantity",
                        value,
                      }),
                  })
                    .attr("type", "number")
                    .attr("step", "any")
                    .attr("min", "0")
                    .class(
                      "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base tabular-nums"
                    )
                ),
                h.label.class("block space-y-1").children(
                  h.span.children("Total que pagaste ($)"),
                  Input(h, {
                    props: {
                      value: model.purchaseForm.totalCost,
                      disabled: model.busy,
                    },
                    onUpdate: ({ value }) =>
                      AppMessage.UpdatedPurchaseField({
                        field: "totalCost",
                        value,
                      }),
                  })
                    .attr("type", "number")
                    .attr("step", "any")
                    .attr("min", "0")
                    .class(
                      "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base tabular-nums"
                    )
                ),
                h.label.class("block space-y-1").children(
                  h.span.children("Nota (opcional)"),
                  Input(h, {
                    props: {
                      value: model.purchaseForm.notes,
                      disabled: model.busy,
                    },
                    onUpdate: ({ value }) =>
                      AppMessage.UpdatedPurchaseField({
                        field: "notes",
                        value,
                      }),
                  })
                    .attr("placeholder", "Ej: Boleta o detalle del local")
                    .class(
                      "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
                    )
                )
              ),
              purchaseUnitCostPreview
                ? h.p
                    .class("text-xs font-medium text-success tabular-nums")
                    .children(
                      `Nuevo costo: ${purchaseUnitCostPreview} por ${unitLabel}`
                    )
                : null,
              Button(h, {
                props: { disabled: model.busy, focusableWhenDisabled: true },
                onPress: AppMessage.SubmittedPurchase(),
              })
                .class(
                  "min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                )
                .children("Guardar compra")
            )
        : null,

      isAdjusting
        ? h.div
            .class(
              "space-y-3 rounded-xl border border-border bg-muted/50 p-3.5 text-xs"
            )
            .children(
              h.p.class("text-sm font-semibold").children("Corregir stock"),
              h.div.class("flex gap-2").children(
                Button(h, {
                  props: { disabled: model.busy },
                  onPress: AppMessage.SetAdjustmentDirection({
                    direction: "add",
                  }),
                })
                  .class(
                    `min-h-10 flex-1 rounded-xl border px-3 text-xs font-semibold ${
                      model.adjustmentForm.direction === "add"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-surface text-foreground"
                    }`
                  )
                  .children("Sumar al stock"),
                Button(h, {
                  props: { disabled: model.busy },
                  onPress: AppMessage.SetAdjustmentDirection({
                    direction: "remove",
                  }),
                })
                  .class(
                    `min-h-10 flex-1 rounded-xl border px-3 text-xs font-semibold ${
                      model.adjustmentForm.direction === "remove"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-surface text-foreground"
                    }`
                  )
                  .children("Restar del stock")
              ),
              h.div.class("grid gap-2.5 sm:grid-cols-2").children(
                h.label.class("block space-y-1").children(
                  h.span.children(`¿Cuánto (${unitLabel})?`),
                  Input(h, {
                    props: {
                      value: model.adjustmentForm.amount,
                      disabled: model.busy,
                    },
                    onUpdate: ({ value }) =>
                      AppMessage.UpdatedAdjustmentField({
                        field: "amount",
                        value,
                      }),
                  })
                    .attr("type", "number")
                    .attr("step", "any")
                    .attr("min", "0")
                    .attr("placeholder", "Ej: 5")
                    .class(
                      "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base tabular-nums"
                    )
                ),
                h.label.class("block space-y-1").children(
                  h.span.children("Nota (opcional)"),
                  Input(h, {
                    props: {
                      value: model.adjustmentForm.notes,
                      disabled: model.busy,
                    },
                    onUpdate: ({ value }) =>
                      AppMessage.UpdatedAdjustmentField({
                        field: "notes",
                        value,
                      }),
                  })
                    .attr("placeholder", "Ej: Se cayó al piso o conteo")
                    .class(
                      "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
                    )
                )
              ),
              Button(h, {
                props: { disabled: model.busy, focusableWhenDisabled: true },
                onPress: AppMessage.SubmittedAdjustment(),
              })
                .class(
                  "min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                )
                .children("Actualizar stock")
            )
        : null,

      isHistoryOpen
        ? h.div
            .class(
              "space-y-3 rounded-xl border border-border bg-muted/40 p-3.5 text-xs"
            )
            .children(
              h.div
                .class("space-y-1.5")
                .children(
                  h.p.class("font-semibold").children("Cambios de precio"),
                  model.expandedPriceHistory.length === 0
                    ? h.p
                        .class("text-muted-foreground")
                        .children("Todavía no hubo cambios de precio.")
                    : h.ul
                        .class("space-y-1")
                        .children(
                          ...model.expandedPriceHistory.map((p) =>
                            h.li
                              .class(
                                "flex items-center justify-between gap-2 tabular-nums"
                              )
                              .children(
                                h.span.children(
                                  `${p.recordedAt.slice(0, 10)} · +${formatQtyWithUnit(p.quantityMillis, m.unit)} por ${formatMoneyMicros(p.totalCostMicros)}`
                                ),
                                h.span
                                  .class("font-semibold")
                                  .children(
                                    `${formatMoneyMicros(p.previousUnitCostMicros)} → ${formatMoneyMicros(p.newUnitCostMicros)}`
                                  )
                              )
                          )
                        )
                ),
              h.div
                .class("space-y-1.5")
                .children(
                  h.p.class("font-semibold").children("Movimientos"),
                  model.expandedMovements.length === 0
                    ? h.p
                        .class("text-muted-foreground")
                        .children("Todavía no hay movimientos.")
                    : h.ul
                        .class("space-y-1")
                        .children(
                          ...model.expandedMovements
                            .slice(0, 12)
                            .map((mv) =>
                              h.li
                                .class(
                                  "flex items-center justify-between gap-2 tabular-nums"
                                )
                                .children(
                                  h.span.children(
                                    `${mv.createdAt.slice(0, 10)} · ${MOVEMENT_LABELS[mv.kind]}${mv.notes ? ` (${mv.notes})` : ""}`
                                  ),
                                  h.span
                                    .class(
                                      `font-semibold ${mv.deltaQtyMillis < 0 ? "text-danger" : "text-success"}`
                                    )
                                    .children(
                                      `${mv.deltaQtyMillis > 0 ? "+" : ""}${formatQtyWithUnit(mv.deltaQtyMillis, m.unit)} → ${formatQtyWithUnit(mv.balanceAfterMillis, m.unit)}`
                                    )
                                )
                            )
                        )
                )
            )
        : null
    );
};

export function renderMaterialsView(h: Html.H<AppMessage>, model: AppModel) {
  const query = model.materialSearch.trim().toLowerCase();
  const filtered = model.workspace.materials.filter((m) => {
    if (
      model.materialLowStockOnly &&
      m.stockQtyMillis > m.lowStockThresholdMillis
    ) {
      return false;
    }
    if (query.length > 0) {
      const hay = `${m.name} ${m.supplierName} ${m.supplierCode}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  return h.div.class("space-y-5").children(
    h.div.class("flex flex-wrap items-center justify-between gap-3").children(
      h.div.children(
        h.h1
          .class("text-lg font-semibold tracking-tight sm:text-xl")
          .children("Insumos"),
        h.p
          .class("text-xs text-muted-foreground")
          .children("Tus cadenas, perlas, broches, códigos y precios.")
      ),
      Button(h, {
        props: { disabled: model.busy },
        onPress: AppMessage.ToggledNewMaterialForm(),
      })
        .class(
          "min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-95"
        )
        .children(model.materialForm.open ? "Cerrar" : "+ Agregar insumo")
    ),

    renderNewMaterialForm(h, model),

    h.div.class("flex flex-wrap items-center gap-2").children(
      Input(h, {
        props: { value: model.materialSearch, disabled: false },
        onUpdate: ({ value }) => AppMessage.UpdatedMaterialSearch({ value }),
      })
        .attr("type", "search")
        .attr("placeholder", "Buscá por nombre, local o código...")
        .class(
          "min-h-11 min-w-52 flex-1 rounded-xl border border-border bg-surface px-3.5 text-base"
        ),
      Button(h, {
        props: { disabled: false },
        onPress: AppMessage.ToggledLowStockFilter(),
      })
        .class(
          `min-h-11 rounded-xl border px-3.5 text-xs font-semibold ${
            model.materialLowStockOnly
              ? "border-warning bg-warning/15 text-warning"
              : "border-border bg-surface hover:bg-muted"
          }`
        )
        .children(
          model.materialLowStockOnly ? "Solo stock bajo ✓" : "Stock bajo"
        )
    ),

    filtered.length === 0
      ? h.div
          .class(
            "space-y-3 rounded-2xl border border-dashed border-border bg-surface p-6 text-center"
          )
          .children(
            h.p
              .class("text-sm text-muted-foreground")
              .children(
                model.workspace.materials.length === 0
                  ? "Todavía no cargaste insumos. Agregá tu primera cadena, perla o broche para empezar."
                  : "No encontramos insumos con esa búsqueda."
              ),
            model.workspace.materials.length === 0 && !model.materialForm.open
              ? Button(h, {
                  props: { disabled: model.busy },
                  onPress: AppMessage.ToggledNewMaterialForm(),
                })
                  .class(
                    "min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
                  )
                  .children("+ Cargar primer insumo")
              : null
          )
      : h.div
          .class("space-y-3")
          .children(...filtered.map((m) => renderMaterialCard(h, m, model)))
  );
}
