import { Button, FileDrop, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import {
  formatMoneyMicros,
  formatQtyWithUnit,
  formatUnitShort,
  toQtyMillis,
} from "../domain/types.ts";
import { scoreVisionBenchmark } from "../domain/vision-accuracy.ts";
import { AppMessage, parseNonNegativeDecimal, type AppModel } from "./model.ts";

const confidenceBadge = (
  confidence: number
): { readonly label: string; readonly cls: string } => {
  if (confidence >= 0.8) {
    return { label: "Segura", cls: "bg-success/15 text-success" };
  }
  if (confidence >= 0.5) {
    return { label: "Bastante segura", cls: "bg-warning/15 text-warning" };
  }
  return { label: "Estimado", cls: "bg-muted text-muted-foreground" };
};

export function renderVisionView(h: Html.H<AppMessage>, model: AppModel) {
  const lab = model.visionLab;
  const materialsById = new Map(
    model.workspace.materials.map((m) => [m.id, m])
  );
  const summary = model.workspace.benchmarkSummary;

  const liveScore =
    lab.lines.length > 0
      ? scoreVisionBenchmark(
          lab.lines.map((line) => {
            const actualOpt = parseNonNegativeDecimal(line.actualQtyInput);
            return {
              materialId: line.materialId,
              materialName: line.materialName,
              unit: line.unit,
              estimatedQtyMillis: line.estimatedQtyMillis,
              actualQtyMillis:
                actualOpt._tag === "Some" ? toQtyMillis(actualOpt.value) : 0,
            };
          }),
          materialsById
        )
      : null;

  return h.div.class("space-y-6").children(
    h.section.class("space-y-3").children(
      h.div.children(
        h.h1
          .class("text-lg font-semibold tracking-tight sm:text-xl")
          .children("Foto IA"),
        h.p
          .class("text-xs text-muted-foreground")
          .children(
            "Sacale una foto a una pieza terminada. La IA intenta contar qué insumos usaste para comparar con tu cuenta real."
          )
      ),

      summary.verifiedCount > 0
        ? h.div
            .class("grid grid-cols-2 gap-3 sm:grid-cols-4")
            .children(
              h.div
                .class("rounded-2xl border border-border bg-surface p-3.5")
                .children(
                  h.p
                    .class("text-xs text-muted-foreground")
                    .children("Fotos probadas"),
                  h.p
                    .class("mt-1 text-xl font-bold tabular-nums")
                    .children(String(summary.verifiedCount))
                ),
              h.div
                .class("rounded-2xl border border-border bg-surface p-3.5")
                .children(
                  h.p
                    .class("text-xs text-muted-foreground")
                    .children("Aciertos exactos"),
                  h.p
                    .class("mt-1 text-xl font-bold tabular-nums")
                    .children(
                      summary.avgExactMatchPct === null
                        ? "—"
                        : `${summary.avgExactMatchPct}%`
                    )
                ),
              h.div
                .class("rounded-2xl border border-border bg-surface p-3.5")
                .children(
                  h.p
                    .class("text-xs text-muted-foreground")
                    .children("Diferencia prom."),
                  h.p
                    .class("mt-1 text-xl font-bold tabular-nums")
                    .children(
                      summary.avgMapePct === null
                        ? "—"
                        : `±${String(summary.avgMapePct).replace(".", ",")}%`
                    )
                ),
              h.div
                .class("rounded-2xl border border-border bg-surface p-3.5")
                .children(
                  h.p
                    .class("text-xs text-muted-foreground")
                    .children("Insumos detectados"),
                  h.p
                    .class("mt-1 text-xl font-bold tabular-nums")
                    .children(
                      summary.avgRecallPct === null
                        ? "—"
                        : `${summary.avgRecallPct}%`
                    )
                )
            )
        : null
    ),

    h.section
      .class(
        "space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-xs sm:p-5"
      )
      .children(
        h.h2.class("text-base font-semibold").children("Probar con una foto"),
        h.div.class("grid gap-3.5 sm:grid-cols-2").children(
          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span.children("¿Qué modelo es?"),
            h.select
              .on("change", ({ value }) =>
                AppMessage.SelectedVisionDesign({ designId: value })
              )
              .class(
                "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
              )
              .children(
                h.option
                  .attr("value", "")
                  .attr(
                    "selected",
                    lab.selectedDesignId === "" ? "" : undefined
                  )
                  .children("Una pieza nueva"),
                ...model.workspace.designs.map((d) => {
                  const opt = h.option.attr("value", d.design.id);
                  return (
                    lab.selectedDesignId === d.design.id
                      ? opt.attr("selected", "")
                      : opt
                  ).children(d.design.name);
                })
              )
          ),
          lab.selectedDesignId === ""
            ? h.label.class("block space-y-1 text-xs font-medium").children(
                h.span.children("Nombre de la pieza"),
                Input(h, {
                  props: {
                    value: lab.customDesignName,
                    disabled: lab.estimating,
                  },
                  onUpdate: ({ value }) =>
                    AppMessage.UpdatedVisionCustomName({ value }),
                })
                  .attr("placeholder", "Ej: Collar con perla y dije")
                  .class(
                    "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
                  )
              )
            : null
        ),

        FileDrop(h, {
          props: {
            accept: ["image/*"],
            multiple: false,
            disabled: lab.estimating,
          },
          onEmit: {
            Picked: ({ files }) =>
              files[0]
                ? AppMessage.PickedVisionPhoto({ file: files[0] })
                : undefined,
            Rejected: ({ reason }) =>
              AppMessage.RejectedVisionPhoto({ reason }),
          },
          view: (drop) =>
            drop
              .root(
                h.div.class(
                  "flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border bg-muted/40 p-5 text-center"
                )
              )
              .children(
                drop
                  .trigger(
                    h.button.class(
                      "min-h-12 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold hover:opacity-90"
                    )
                  )
                  .children(
                    lab.photoName ? "Elegir otra foto" : "Sacar o elegir foto"
                  ),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(
                    "Las fotos quedan privadas y no se guardan en ningún lado."
                  )
              ),
        }),

        lab.photoDataUrl
          ? h.div.class("flex flex-wrap items-center gap-4").children(
              h.img
                .attr("src", lab.photoDataUrl)
                .attr("alt", "Foto de la pieza elegida")
                .class(
                  "h-32 w-32 rounded-2xl border border-border object-cover"
                ),
              Button(h, {
                props: {
                  disabled: lab.estimating || model.busy,
                  focusableWhenDisabled: true,
                },
                onPress: AppMessage.RequestedVisionEstimate(),
              })
                .class(
                  "min-h-12 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:opacity-95"
                )
                .children(
                  lab.estimating
                    ? "Analizando foto..."
                    : "Contar insumos en la foto"
                )
            )
          : null,

        lab.lines.length > 0
          ? h.div.class("space-y-3 border-t border-border pt-4").children(
              h.div
                .class("flex flex-wrap items-center justify-between gap-2")
                .children(
                  h.div.children(
                    h.h3
                      .class("text-sm font-semibold")
                      .children("Estimación IA vs. tu cuenta real"),
                    lab.estimateNotes
                      ? h.p
                          .class("text-xs text-muted-foreground")
                          .children(lab.estimateNotes)
                      : null
                  ),
                  liveScore
                    ? h.span
                        .class(
                          "rounded-full bg-accent px-3 py-1 text-xs font-semibold tabular-nums"
                        )
                        .children(
                          `Acierto: ${liveScore.exactMatchPct ?? "—"}% · Est. ${formatMoneyMicros(liveScore.estimatedCostMicros)} vs. Real ${formatMoneyMicros(liveScore.actualCostMicros)}`
                        )
                    : null
                ),

              h.div.class("space-y-2").children(
                ...lab.lines.map((line, index) => {
                  const badge = confidenceBadge(line.confidence);
                  const unitLabel = formatUnitShort(line.unit);
                  return h.div
                    .class(
                      "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs"
                    )
                    .children(
                      h.div
                        .class("min-w-0 flex-1 space-y-0.5")
                        .children(
                          h.div
                            .class("flex flex-wrap items-center gap-2")
                            .children(
                              h.p
                                .class("text-sm font-semibold")
                                .children(line.materialName),
                              h.span
                                .class(
                                  `rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`
                                )
                                .children(badge.label)
                            ),
                          h.p
                            .class("text-muted-foreground tabular-nums")
                            .children(
                              `La IA estimó: ${formatQtyWithUnit(line.estimatedQtyMillis, line.unit)}${line.reasoning ? ` · ${line.reasoning}` : ""}`
                            )
                        ),
                      h.label.class("flex items-center gap-2").children(
                        h.span
                          .class("text-muted-foreground")
                          .children(`Tu cuenta (${unitLabel}):`),
                        Input(h, {
                          props: {
                            value: line.actualQtyInput,
                            disabled: lab.savingBenchmark || model.busy,
                          },
                          onUpdate: ({ value }) =>
                            AppMessage.UpdatedVisionActualQty({
                              index,
                              value,
                            }),
                        })
                          .attr("type", "number")
                          .attr("step", "any")
                          .class(
                            "min-h-10 w-20 rounded-xl border border-border bg-surface px-2 text-center text-base tabular-nums"
                          )
                      )
                    );
                })
              ),

              Input(h, {
                props: {
                  value: lab.benchmarkNotes,
                  disabled: lab.savingBenchmark,
                },
                onUpdate: ({ value }) =>
                  AppMessage.UpdatedVisionNotes({ value }),
              })
                .attr(
                  "placeholder",
                  "Nota sobre la luz o el ángulo de la foto (opcional)"
                )
                .class(
                  "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
                ),

              h.div.class("flex flex-wrap gap-2").children(
                Button(h, {
                  props: {
                    disabled: lab.savingBenchmark || model.busy,
                    focusableWhenDisabled: true,
                  },
                  onPress: AppMessage.RequestedSaveVisionBenchmark(),
                })
                  .class(
                    "min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
                  )
                  .children("Guardar prueba"),

                lab.selectedDesignId.length > 0
                  ? Button(h, {
                      props: {
                        disabled: model.busy,
                        focusableWhenDisabled: true,
                      },
                      onPress: AppMessage.RequestedApplyVisionToRecipe(),
                    })
                      .class(
                        "min-h-11 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
                      )
                      .children("Usar estas cantidades como materiales")
                  : null
              )
            )
          : null
      ),

    h.section
      .class("space-y-2.5")
      .children(
        h.h2
          .class("text-base font-semibold tracking-tight")
          .children("Pruebas anteriores"),
        model.workspace.benchmarks.length === 0
          ? h.p
              .class("text-sm text-muted-foreground")
              .children("Todavía no guardaste ninguna prueba con foto.")
          : h.ul
              .class("space-y-2")
              .children(
                ...model.workspace.benchmarks.map((b) =>
                  h.li
                    .class(
                      "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-xs"
                    )
                    .children(
                      h.div
                        .class("space-y-0.5")
                        .children(
                          h.p
                            .class("text-sm font-semibold")
                            .children(b.designName),
                          h.p
                            .class("text-muted-foreground")
                            .children(b.createdAt.slice(0, 10))
                        ),
                      h.div
                        .class("text-right tabular-nums")
                        .children(
                          h.p
                            .class("font-semibold")
                            .children(
                              `Acierto ${b.overallExactMatchPct ?? "—"}% · Dif. ±${b.overallMapePct ?? "—"}%`
                            ),
                          h.p
                            .class("text-muted-foreground")
                            .children(
                              `Est. ${formatMoneyMicros(b.estimatedCostMicros)} vs. Real ${formatMoneyMicros(b.actualCostMicros)}`
                            )
                        )
                    )
                )
              )
      )
  );
}
