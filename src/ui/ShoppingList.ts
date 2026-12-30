import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import { formatMoneyMicros, formatQtyWithUnit } from "../domain/types.ts";
import { AppRoute } from "../routes.ts";
import { ds } from "./designSystem.ts";
import { AppMessage, type ViewModel } from "./model.ts";

export const renderShoppingList = (h: Html.H<AppMessage>, model: ViewModel) => {
  const forecasts = model.workspace.forecasts.filter(
    (f) => f.recipeLineCount > 0
  );
  const count = model.batchPlanResult?.shortfalls.length ?? 0;
  const missing =
    count === 1 ? "Falta comprar 1 insumo" : `Faltan comprar ${count} insumos`;
  return h.section.class("space-y-3").children(
    Button(h, {
      props: { disabled: false },
      onPress: AppMessage.ToggledBatchPlanner(),
    })
      .class("min-h-11 font-semibold text-primary-text")
      .children("‹ Insumos"),
    h.div
      .class("space-y-4 rounded-2xl border border-border bg-surface p-4")
      .children(
        h.div.children(
          h.h2
            .class("text-sm font-semibold")
            .children("Lista de compras para reponer"),
          h.p
            .class("text-xs text-muted-foreground")
            .children(
              "Escribí cuántas piezas de cada modelo querés armar y te mostramos qué comprar en cada local."
            )
        ),
        forecasts.length === 0
          ? h.div
              .class("space-y-3")
              .children(
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(
                    "Primero creá un modelo y cargá sus materiales para armar la lista de compras."
                  ),
                h.a
                  .attr("href", AppRoute.Designs.href())
                  .class(`${ds.btn.primaryPill} min-h-10 px-4 text-xs`)
                  .children("Ir a Modelos")
              )
          : h.div.class("grid grid-cols-1 gap-2 sm:grid-cols-2").children(
              ...forecasts.map((f) =>
                h.div
                  .class(
                    "flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2"
                  )
                  .children(
                    h.span
                      .class("min-w-0 break-words text-sm font-medium")
                      .children(f.designName),
                    Input(h, {
                      props: {
                        value: model.batchTargets[f.designId] ?? "0",
                        disabled: model.busy,
                      },
                      onUpdate: ({ value }) =>
                        AppMessage.UpdatedBatchTarget({
                          designId: f.designId,
                          value,
                        }),
                    })
                      .attr("aria-label", `Cantidad de ${f.designName}`)
                      .attr("type", "number")
                      .attr("min", "0")
                      .class(
                        "min-h-11 w-20 shrink-0 rounded-lg border border-border bg-background px-2 text-center text-base tabular-nums"
                      )
                  )
              )
            ),
        forecasts.length === 0
          ? null
          : Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.RequestedComputeBatchPlan(),
            })
              .class(
                "min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-95"
              )
              .children("Ver qué comprar"),

        model.batchPlanResult
          ? h.div
              .class("space-y-2 rounded-xl bg-muted/60 p-3 text-xs")
              .children(
                h.p
                  .class("text-sm font-semibold tabular-nums")
                  .children(
                    model.batchPlanResult.canFulfillAll
                      ? `¡Ya tenés todo en stock! Costo de materiales: ${formatMoneyMicros(model.batchPlanResult.totalBuildCostMicros)}`
                      : `${missing} · Aprox. ${formatMoneyMicros(model.batchPlanResult.totalEstimatedRestockCostMicros)}`
                  ),
                ...model.batchPlanResult.shortfalls.map((s) =>
                  h.div
                    .class(
                      "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2.5"
                    )
                    .children(
                      h.span
                        .class("font-medium")
                        .children(
                          `${s.supplierName}${s.supplierCode ? ` (Cód: ${s.supplierCode})` : ""} — ${s.materialName}`
                        ),
                      h.span
                        .class("font-semibold text-danger tabular-nums")
                        .children(
                          `Comprar ${formatQtyWithUnit(s.deficitMillis, s.unit)} (~${formatMoneyMicros(s.estimatedRestockCostMicros)})`
                        )
                    )
                )
              )
          : null
      )
  );
};
