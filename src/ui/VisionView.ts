import { Button, FileDrop, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import {
  formatMoneyMicros,
  formatQtyWithUnit,
  toQtyMillis,
} from "../domain/types.ts";
import { scoreVisionBenchmark } from "../domain/vision-accuracy.ts";
import { AppMessage, parseNonNegativeDecimal, type AppModel } from "./model.ts";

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
          .children("AI Vision Lab"),
        h.p
          .class("text-xs text-muted-foreground")
          .children(
            "Test how accurately a vision model counts Materials from a finished photo compared to your measured Recipe."
          )
      ),

      h.div
        .class("grid grid-cols-2 gap-3 sm:grid-cols-4")
        .children(
          h.div
            .class("rounded-2xl border border-border bg-surface p-3.5")
            .children(
              h.p
                .class("text-xs text-muted-foreground")
                .children("Verified Checks"),
              h.p
                .class("mt-1 text-xl font-bold tabular-nums")
                .children(String(summary.verifiedCount))
            ),
          h.div
            .class("rounded-2xl border border-border bg-surface p-3.5")
            .children(
              h.p
                .class("text-xs text-muted-foreground")
                .children("Avg Exact Match"),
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
                .children("Avg Qty Error (MAPE)"),
              h.p
                .class("mt-1 text-xl font-bold tabular-nums")
                .children(
                  summary.avgMapePct === null ? "—" : `${summary.avgMapePct}%`
                )
            ),
          h.div
            .class("rounded-2xl border border-border bg-surface p-3.5")
            .children(
              h.p
                .class("text-xs text-muted-foreground")
                .children("Material Recall"),
              h.p
                .class("mt-1 text-xl font-bold tabular-nums")
                .children(
                  summary.avgRecallPct === null
                    ? "—"
                    : `${summary.avgRecallPct}%`
                )
            )
        )
    ),

    h.section
      .class(
        "space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-xs"
      )
      .children(
        h.h2.class("text-base font-semibold").children("Run Photo Check"),
        h.div.class("grid gap-3 sm:grid-cols-2").children(
          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span.children("Compare Against Design (Optional)"),
            h.select
              .on("change", ({ value }) =>
                AppMessage.SelectedVisionDesign({ designId: value })
              )
              .class(
                "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
              )
              .children(
                h.option
                  .attr("value", "")
                  .attr(
                    "selected",
                    lab.selectedDesignId === "" ? "" : undefined
                  )
                  .children("New / Custom Prototype"),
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
                h.span.children("Prototype Name"),
                Input(h, {
                  props: {
                    value: lab.customDesignName,
                    disabled: lab.estimating,
                  },
                  onUpdate: ({ value }) =>
                    AppMessage.UpdatedVisionCustomName({ value }),
                })
                  .attr("placeholder", "e.g. Pearl Drop Prototype")
                  .class(
                    "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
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
                      "min-h-10 rounded-xl bg-accent px-4 py-2 text-xs font-semibold hover:opacity-90"
                    )
                  )
                  .children(
                    lab.photoName
                      ? `Change Photo (${lab.photoName})`
                      : "Snap or Choose Accessory Photo"
                  ),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(
                    "Photos are processed in memory and not stored in cloud storage."
                  )
              ),
        }),

        lab.photoDataUrl
          ? h.div.class("flex flex-wrap items-center gap-4").children(
              h.img
                .attr("src", lab.photoDataUrl)
                .attr("alt", "Selected accessory photo")
                .class(
                  "h-28 w-28 rounded-xl border border-border object-cover"
                ),
              Button(h, {
                props: {
                  disabled: lab.estimating || model.busy,
                  focusableWhenDisabled: true,
                },
                onPress: AppMessage.RequestedVisionEstimate(),
              })
                .class(
                  "min-h-11 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-95"
                )
                .children(
                  lab.estimating ? "Analyzing Photo..." : "Run AI Vision Check"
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
                      .children(
                        `AI Estimate vs Actual (${lab.provider} · ${lab.model})`
                      ),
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
                          `Exact: ${liveScore.exactMatchPct ?? "—"}% · Est ${formatMoneyMicros(liveScore.estimatedCostMicros)} vs Actual ${formatMoneyMicros(liveScore.actualCostMicros)}`
                        )
                    : null
                ),

              h.div.class("space-y-2").children(
                ...lab.lines.map((line, index) =>
                  h.div
                    .class(
                      "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-xs"
                    )
                    .children(
                      h.div
                        .class("min-w-0 flex-1")
                        .children(
                          h.p
                            .class("font-semibold")
                            .children(line.materialName),
                          h.p
                            .class("text-muted-foreground tabular-nums")
                            .children(
                              `AI: ${formatQtyWithUnit(line.estimatedQtyMillis, line.unit)} (${Math.round(line.confidence * 100)}% conf.)${line.reasoning ? ` · ${line.reasoning}` : ""}`
                            )
                        ),
                      h.label.class("flex items-center gap-1.5").children(
                        h.span
                          .class("text-muted-foreground")
                          .children(`Actual (${line.unit}):`),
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
                            "min-h-9 w-20 rounded-lg border border-border bg-surface px-2 text-center text-sm tabular-nums"
                          )
                      )
                    )
                )
              ),

              Input(h, {
                props: {
                  value: lab.benchmarkNotes,
                  disabled: lab.savingBenchmark,
                },
                onUpdate: ({ value }) =>
                  AppMessage.UpdatedVisionNotes({ value }),
              })
                .attr("placeholder", "Lighting or angle notes for this test...")
                .class(
                  "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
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
                    "min-h-10 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
                  )
                  .children("Save Vision Benchmark"),

                lab.selectedDesignId.length > 0
                  ? Button(h, {
                      props: {
                        disabled: model.busy,
                        focusableWhenDisabled: true,
                      },
                      onPress: AppMessage.RequestedApplyVisionToRecipe(),
                    })
                      .class(
                        "min-h-10 rounded-xl border border-border px-4 text-xs font-semibold hover:bg-muted"
                      )
                      .children("Apply Actuals to Design Recipe")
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
          .children("Benchmark History"),
        model.workspace.benchmarks.length === 0
          ? h.p
              .class("text-sm text-muted-foreground")
              .children("No Vision Benchmarks saved yet.")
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
                            .children(
                              `${b.createdAt.slice(0, 10)} · ${b.provider} (${b.model})`
                            )
                        ),
                      h.div
                        .class("text-right tabular-nums")
                        .children(
                          h.p
                            .class("font-semibold")
                            .children(
                              `Exact ${b.overallExactMatchPct ?? "—"}% · MAPE ${b.overallMapePct ?? "—"}%`
                            ),
                          h.p
                            .class("text-muted-foreground")
                            .children(
                              `Est ${formatMoneyMicros(b.estimatedCostMicros)} vs Actual ${formatMoneyMicros(b.actualCostMicros)}`
                            )
                        )
                    )
                )
              )
      )
  );
}
