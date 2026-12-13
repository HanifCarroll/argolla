import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import {
  MATERIAL_CATEGORIES,
  MATERIAL_UNITS,
  formatMoneyMicros,
  formatQtyWithUnit,
  type Material,
} from "../domain/types.ts";
import { AppMessage, type AppModel } from "./model.ts";

const renderSelectOptions = (
  h: Html.H<AppMessage>,
  options: ReadonlyArray<{ readonly value: string; readonly label: string }>,
  selectedValue: string
) =>
  options.map((opt) => {
    const base = h.option.attr("value", opt.value);
    return (
      opt.value === selectedValue ? base.attr("selected", "") : base
    ).children(opt.label);
  });

const renderNewMaterialForm = (h: Html.H<AppMessage>, model: AppModel) => {
  const f = model.materialForm;
  if (!f.open) return null;

  return h.section
    .class(
      "space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-xs"
    )
    .children(
      h.h2.class("text-base font-semibold").children("Add Raw Material"),
      h.div.class("grid gap-3 sm:grid-cols-2").children(
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Material Name"),
          Input(h, {
            props: { value: f.name, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewMaterialField({ field: "name", value }),
          })
            .attr("placeholder", "e.g. 6mm Freshwater Pearl")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Category"),
          h.select
            .on("change", ({ value }) =>
              AppMessage.UpdatedNewMaterialField({ field: "category", value })
            )
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm capitalize"
            )
            .children(
              ...renderSelectOptions(
                h,
                MATERIAL_CATEGORIES.map((c) => ({ value: c, label: c })),
                f.category
              )
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Preferred Store / Supplier"),
          Input(h, {
            props: { value: f.supplierName, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewMaterialField({
                field: "supplierName",
                value,
              }),
          })
            .attr("placeholder", "e.g. Once Beads Atelier")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Store Item Code"),
          Input(h, {
            props: { value: f.supplierCode, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewMaterialField({
                field: "supplierCode",
                value,
              }),
          })
            .attr("placeholder", "e.g. PRL-06-WHT")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Unit"),
          h.select
            .on("change", ({ value }) =>
              AppMessage.UpdatedNewMaterialField({ field: "unit", value })
            )
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
            )
            .children(
              ...renderSelectOptions(
                h,
                MATERIAL_UNITS.map((u) => ({ value: u, label: u })),
                f.unit
              )
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children(`Opening Stock (${f.unit})`),
          Input(h, {
            props: { value: f.stockQty, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewMaterialField({ field: "stockQty", value }),
          })
            .attr("type", "number")
            .attr("step", "any")
            .attr("min", "0")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Unit Cost ($)"),
          Input(h, {
            props: { value: f.unitCost, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewMaterialField({ field: "unitCost", value }),
          })
            .attr("type", "number")
            .attr("step", "any")
            .attr("min", "0")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children(`Low-Stock Alert (${f.unit})`),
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
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
            )
        )
      ),
      h.div.class("flex items-center justify-end gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ToggledNewMaterialForm(),
        })
          .class(
            "min-h-10 rounded-xl border border-border px-4 text-xs font-semibold hover:bg-muted"
          )
          .children("Cancel"),
        Button(h, {
          props: { disabled: model.busy, focusableWhenDisabled: true },
          onPress: AppMessage.SubmittedNewMaterial(),
        })
          .class(
            "min-h-10 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-95"
          )
          .children("Save Material")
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
                      "rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium capitalize text-muted-foreground"
                    )
                    .children(m.category)
                ),
              h.p
                .class("text-xs text-muted-foreground")
                .children(
                  m.supplierCode
                    ? `${m.supplierName} · Code: ${m.supplierCode}`
                    : m.supplierName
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
                  `${formatMoneyMicros(m.currentUnitCostMicros)} / ${m.unit}`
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
            "min-h-9 rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold hover:opacity-90"
          )
          .children(isPurchasing ? "Close Restock" : "+ Restock (Purchase)"),

        Button(h, {
          props: { disabled: model.busy },
          onPress: isAdjusting
            ? AppMessage.ClosedAdjustmentForm()
            : AppMessage.OpenedAdjustmentForm({ materialId: m.id }),
        })
          .class(
            "min-h-9 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted"
          )
          .children(isAdjusting ? "Close Adjust" : "Adjust Count"),

        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.RequestedToggleHistory({ materialId: m.id }),
        })
          .class(
            "min-h-9 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted"
          )
          .children(isHistoryOpen ? "Hide History" : "Price & Ledger")
      ),

      isPurchasing
        ? h.div
            .class(
              "space-y-3 rounded-xl border border-border bg-muted/50 p-3 text-xs"
            )
            .children(
              h.p
                .class("font-semibold")
                .children(
                  "Log Purchase (updates stock + unit cost + price history)"
                ),
              h.div.class("grid gap-2 sm:grid-cols-3").children(
                h.label.class("block space-y-1").children(
                  h.span.children(`Quantity bought (${m.unit})`),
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
                    .class(
                      "min-h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-sm tabular-nums"
                    )
                ),
                h.label.class("block space-y-1").children(
                  h.span.children("Total paid ($)"),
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
                    .class(
                      "min-h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-sm tabular-nums"
                    )
                ),
                h.label.class("block space-y-1").children(
                  h.span.children("Notes"),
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
                    .attr("placeholder", "Optional receipt note")
                    .class(
                      "min-h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-sm"
                    )
                )
              ),
              Button(h, {
                props: { disabled: model.busy, focusableWhenDisabled: true },
                onPress: AppMessage.SubmittedPurchase(),
              })
                .class(
                  "min-h-9 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground"
                )
                .children("Record Purchase")
            )
        : null,

      isAdjusting
        ? h.div
            .class(
              "space-y-3 rounded-xl border border-border bg-muted/50 p-3 text-xs"
            )
            .children(
              h.p
                .class("font-semibold")
                .children("Manual Stock Adjustment (+ to add, - to remove)"),
              h.div.class("grid gap-2 sm:grid-cols-2").children(
                h.label.class("block space-y-1").children(
                  h.span.children(`Change (${m.unit})`),
                  Input(h, {
                    props: {
                      value: model.adjustmentForm.deltaQty,
                      disabled: model.busy,
                    },
                    onUpdate: ({ value }) =>
                      AppMessage.UpdatedAdjustmentField({
                        field: "deltaQty",
                        value,
                      }),
                  })
                    .attr("type", "number")
                    .attr("step", "any")
                    .attr("placeholder", "e.g. -5 or 10")
                    .class(
                      "min-h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-sm tabular-nums"
                    )
                ),
                h.label.class("block space-y-1").children(
                  h.span.children("Reason"),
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
                    .attr("placeholder", "e.g. Physical count correction")
                    .class(
                      "min-h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-sm"
                    )
                )
              ),
              Button(h, {
                props: { disabled: model.busy, focusableWhenDisabled: true },
                onPress: AppMessage.SubmittedAdjustment(),
              })
                .class(
                  "min-h-9 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground"
                )
                .children("Apply Adjustment")
            )
        : null,

      isHistoryOpen
        ? h.div
            .class(
              "space-y-3 rounded-xl border border-border bg-muted/40 p-3 text-xs"
            )
            .children(
              h.div
                .class("space-y-1.5")
                .children(
                  h.p.class("font-semibold").children("Price History"),
                  model.expandedPriceHistory.length === 0
                    ? h.p
                        .class("text-muted-foreground")
                        .children("No price changes recorded yet.")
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
                                  `${p.recordedAt.slice(0, 10)} · +${formatQtyWithUnit(p.quantityMillis, m.unit)} for ${formatMoneyMicros(p.totalCostMicros)}`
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
                  h.p.class("font-semibold").children("Recent Stock Movements"),
                  model.expandedMovements.length === 0
                    ? h.p
                        .class("text-muted-foreground")
                        .children("No stock movements yet.")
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
                                    `${mv.createdAt.slice(0, 10)} · ${mv.kind}${mv.notes ? ` (${mv.notes})` : ""}`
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
          .children("Materials"),
        h.p
          .class("text-xs text-muted-foreground")
          .children(
            "Raw supplies, store codes, stock counts, and automatic unit costs."
          )
      ),
      Button(h, {
        props: { disabled: model.busy },
        onPress: AppMessage.ToggledNewMaterialForm(),
      })
        .class(
          "min-h-10 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95"
        )
        .children(model.materialForm.open ? "Close Form" : "+ Add Material")
    ),

    renderNewMaterialForm(h, model),

    h.div.class("flex flex-wrap items-center gap-2").children(
      Input(h, {
        props: { value: model.materialSearch, disabled: false },
        onUpdate: ({ value }) => AppMessage.UpdatedMaterialSearch({ value }),
      })
        .attr("type", "search")
        .attr("placeholder", "Search name, store, or item code (e.g. PRL-06)")
        .class(
          "min-h-10 min-w-52 flex-1 rounded-xl border border-border bg-surface px-3.5 text-sm"
        ),
      Button(h, {
        props: { disabled: false },
        onPress: AppMessage.ToggledLowStockFilter(),
      })
        .class(
          `min-h-10 rounded-xl border px-3.5 text-xs font-semibold ${
            model.materialLowStockOnly
              ? "border-warning bg-warning/15 text-warning"
              : "border-border bg-surface hover:bg-muted"
          }`
        )
        .children(model.materialLowStockOnly ? "Low Stock Only ✓" : "Low Stock")
    ),

    filtered.length === 0
      ? h.div
          .class(
            "rounded-2xl border border-dashed border-border bg-surface p-6 text-center text-sm text-muted-foreground"
          )
          .children(
            model.workspace.materials.length === 0
              ? "No materials yet. Tap + Add Material to log your first chain, pearl, or clasp."
              : "No materials match your search."
          )
      : h.div
          .class("space-y-3")
          .children(...filtered.map((m) => renderMaterialCard(h, m, model)))
  );
}
