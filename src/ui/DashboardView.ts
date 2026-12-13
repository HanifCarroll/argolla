import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import {
  formatMoneyMicros,
  formatQtyWithUnit,
  type BuildRecord,
  type DesignForecast,
} from "../domain/types.ts";
import { AppRoute } from "../routes.ts";
import { AppMessage, type AppModel } from "./model.ts";

const renderForecastCard = (
  h: Html.H<AppMessage>,
  forecast: DesignForecast,
  model: AppModel
) => {
  const buildQtyStr = model.buildQuantities[forecast.designId] ?? "1";
  const parsedQty = Math.floor(Number(buildQtyStr));
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;
  const hasRecipe = forecast.recipeLineCount > 0;
  const canLog = hasRecipe && forecast.canBuild >= validQty && !model.busy;

  let badgeClass = "bg-success/15 text-success";
  if (!hasRecipe) {
    badgeClass = "bg-muted text-muted-foreground";
  } else if (forecast.canBuild === 0) {
    badgeClass = "bg-danger/15 text-danger";
  } else if (forecast.canBuild <= 3) {
    badgeClass = "bg-warning/15 text-warning";
  }
  const badgeText = hasRecipe
    ? `Can build ${forecast.canBuild}`
    : "No recipe yet";

  return h.article
    .class(
      "flex flex-col justify-between gap-4 rounded-2xl border border-border bg-surface p-4 shadow-xs"
    )
    .children(
      h.div.class("space-y-2").children(
        h.div
          .class("flex items-start justify-between gap-3")
          .children(
            h.div
              .class("min-w-0")
              .children(
                h.h3
                  .class("truncate text-base font-semibold tracking-tight")
                  .children(forecast.designName),
                h.p
                  .class("text-xs capitalize text-muted-foreground")
                  .children(
                    forecast.sku
                      ? `${forecast.category} · ${forecast.sku}`
                      : forecast.category
                  )
              ),
            h.span
              .class(
                `shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${badgeClass}`
              )
              .children(badgeText)
          ),

        h.div
          .class(
            "grid grid-cols-3 gap-2 rounded-xl bg-muted/60 px-3 py-2 text-xs"
          )
          .children(
            h.div.children(
              h.span
                .class("block text-muted-foreground")
                .children("Material cost"),
              h.span
                .class("font-semibold tabular-nums")
                .children(formatMoneyMicros(forecast.unitCostMicros))
            ),
            h.div.children(
              h.span.class("block text-muted-foreground").children("Retail"),
              h.span
                .class("font-semibold tabular-nums")
                .children(
                  forecast.retailPriceMicros === null
                    ? "—"
                    : formatMoneyMicros(forecast.retailPriceMicros)
                )
            ),
            h.div.children(
              h.span.class("block text-muted-foreground").children("Margin"),
              h.span
                .class("font-semibold tabular-nums")
                .children(
                  forecast.grossMarginPct === null
                    ? "—"
                    : `${forecast.grossMarginPct}%`
                )
            )
          ),

        forecast.bottleneckMaterialNames.length > 0
          ? h.p
              .class("text-xs text-muted-foreground")
              .children(
                `Bottleneck: ${forecast.bottleneckMaterialNames.join(", ")}`
              )
          : h.p
              .class("text-xs text-muted-foreground")
              .children("Add a Recipe in Designs to track build capacity.")
      ),

      hasRecipe
        ? h.div.class("flex items-center gap-2 pt-1").children(
            Input(h, {
              props: { value: buildQtyStr, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedBuildQty({
                  designId: forecast.designId,
                  value,
                }),
            })
              .attr("type", "number")
              .attr("min", "1")
              .attr(
                "aria-label",
                `Quantity to build for ${forecast.designName}`
              )
              .class(
                "min-h-10 w-18 rounded-xl border border-border bg-background px-3 text-center text-sm font-medium tabular-nums"
              ),
            Button(h, {
              props: { disabled: !canLog, focusableWhenDisabled: true },
              onPress: AppMessage.RequestedLogBuild({
                designId: forecast.designId,
                quantityBuilt: validQty,
              }),
            })
              .class(
                `min-h-10 flex-1 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  canLog
                    ? "bg-primary text-primary-foreground hover:opacity-95"
                    : "cursor-not-allowed bg-muted text-muted-foreground"
                }`
              )
              .children(
                forecast.canBuild === 0
                  ? "Out of stock"
                  : `Log Build (${validQty})`
              )
          )
        : h.a
            .attr("href", AppRoute.Designs.href())
            .class(
              "inline-flex min-h-10 items-center justify-center rounded-xl border border-border px-3 text-xs font-semibold hover:bg-muted"
            )
            .children("Set up Recipe")
    );
};

const renderBuildRow = (
  h: Html.H<AppMessage>,
  build: BuildRecord,
  busy: boolean
) => {
  const isVoided = build.status === "voided";
  return h.li
    .class(
      "flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3"
    )
    .children(
      h.div
        .class("min-w-0 space-y-0.5")
        .children(
          h.div
            .class("flex items-center gap-2")
            .children(
              h.span
                .class(
                  `truncate text-sm font-semibold ${isVoided ? "line-through text-muted-foreground" : ""}`
                )
                .children(`${build.quantityBuilt} × ${build.designName}`),
              isVoided
                ? h.span
                    .class(
                      "rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                    )
                    .children("Undone")
                : null
            ),
          h.p
            .class("text-xs text-muted-foreground tabular-nums")
            .children(
              `${formatMoneyMicros(build.totalCostMicros)} total · ${build.builtAt.slice(0, 10)}`
            )
        ),
      isVoided
        ? null
        : Button(h, {
            props: { disabled: busy, focusableWhenDisabled: true },
            onPress: AppMessage.RequestedVoidBuild({ buildId: build.id }),
          })
            .class(
              "min-h-9 shrink-0 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted"
            )
            .children("Undo")
    );
};

export function renderDashboardView(h: Html.H<AppMessage>, model: AppModel) {
  const { forecasts } = model.workspace;
  const readyDesigns = forecasts.filter((f) => f.canBuild > 0).length;
  const lowStock = model.workspace.lowStockMaterials;
  const builds = model.workspace.recentBuilds;

  return h.div.class("space-y-6").children(
    h.section
      .class("grid grid-cols-3 gap-3")
      .children(
        h.div
          .class("rounded-2xl border border-border bg-surface p-3.5 sm:p-4")
          .children(
            h.p
              .class("text-xs text-muted-foreground")
              .children("Ready Designs"),
            h.p
              .class("mt-1 text-2xl font-bold tabular-nums")
              .children(`${readyDesigns}/${forecasts.length}`)
          ),
        h.div
          .class("rounded-2xl border border-border bg-surface p-3.5 sm:p-4")
          .children(
            h.p.class("text-xs text-muted-foreground").children("Low Stock"),
            h.p
              .class(
                `mt-1 text-2xl font-bold tabular-nums ${lowStock.length > 0 ? "text-warning" : ""}`
              )
              .children(String(lowStock.length))
          ),
        h.div
          .class("rounded-2xl border border-border bg-surface p-3.5 sm:p-4")
          .children(
            h.p
              .class("text-xs text-muted-foreground")
              .children("Builds Logged"),
            h.p
              .class("mt-1 text-2xl font-bold tabular-nums")
              .children(
                String(builds.filter((b) => b.status === "active").length)
              )
          )
      ),

    h.section.class("space-y-3").children(
      h.div.class("flex items-center justify-between gap-3").children(
        h.div.children(
          h.h1
            .class("text-lg font-semibold tracking-tight sm:text-xl")
            .children("Build Forecast"),
          h.p
            .class("text-xs text-muted-foreground")
            .children(
              "Live capacity from current Material stock. Logging a Build deducts every Recipe Material automatically."
            )
        ),
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ToggledBatchPlanner(),
        })
          .class(
            "min-h-10 shrink-0 rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold hover:bg-muted"
          )
          .children(model.batchPlanOpen ? "Hide Planner" : "Batch Planner")
      ),

      model.batchPlanOpen
        ? h.div
            .class("space-y-4 rounded-2xl border border-border bg-surface p-4")
            .children(
              h.div.children(
                h.h2
                  .class("text-sm font-semibold")
                  .children("Market & Restock Batch Planner"),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(
                    "Enter target units across multiple Designs to see shared Material shortfalls grouped by supplier."
                  )
              ),
              forecasts.length === 0
                ? h.p
                    .class("text-xs text-muted-foreground")
                    .children("Create Designs with Recipes first.")
                : h.div.class("grid gap-2 sm:grid-cols-2").children(
                    ...forecasts.map((f) =>
                      h.div
                        .class(
                          "flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2"
                        )
                        .children(
                          h.span
                            .class("truncate text-sm font-medium")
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
                            .attr("type", "number")
                            .attr("min", "0")
                            .class(
                              "min-h-9 w-20 rounded-lg border border-border bg-background px-2 text-center text-sm tabular-nums"
                            )
                        )
                    )
                  ),
              Button(h, {
                props: { disabled: model.busy },
                onPress: AppMessage.RequestedComputeBatchPlan(),
              })
                .class(
                  "min-h-10 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95"
                )
                .children("Calculate Shopping List"),

              model.batchPlanResult
                ? h.div
                    .class("space-y-2 rounded-xl bg-muted/60 p-3 text-xs")
                    .children(
                      h.p
                        .class("font-semibold tabular-nums")
                        .children(
                          model.batchPlanResult.canFulfillAll
                            ? `All materials in stock! Total build cost: ${formatMoneyMicros(model.batchPlanResult.totalBuildCostMicros)}`
                            : `Restock needed (${model.batchPlanResult.shortfalls.length} materials) · Est. restock: ${formatMoneyMicros(model.batchPlanResult.totalEstimatedRestockCostMicros)}`
                        ),
                      ...model.batchPlanResult.shortfalls.map((s) =>
                        h.div
                          .class(
                            "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
                          )
                          .children(
                            h.span
                              .class("font-medium")
                              .children(
                                `${s.supplierName}${s.supplierCode ? ` (${s.supplierCode})` : ""} — ${s.materialName}`
                              ),
                            h.span
                              .class("font-semibold text-danger tabular-nums")
                              .children(
                                `Buy ${formatQtyWithUnit(s.deficitMillis, s.unit)} (~${formatMoneyMicros(s.estimatedRestockCostMicros)})`
                              )
                          )
                      )
                    )
                : null
            )
        : null,

      forecasts.length === 0
        ? h.div
            .class(
              "rounded-2xl border border-dashed border-border bg-surface p-6 text-center text-sm text-muted-foreground"
            )
            .children(
              "No Designs yet. Add your raw Materials first, then create a Design and its Recipe."
            )
        : h.div
            .class("grid gap-3 sm:grid-cols-2")
            .children(...forecasts.map((f) => renderForecastCard(h, f, model)))
    ),

    lowStock.length > 0
      ? h.section
          .class("space-y-2.5")
          .children(
            h.h2
              .class("text-base font-semibold tracking-tight")
              .children("Low-Stock Materials"),
            h.ul
              .class("grid gap-2 sm:grid-cols-2")
              .children(
                ...lowStock.map((m) =>
                  h.li
                    .class(
                      "flex items-center justify-between gap-3 rounded-xl border border-warning/40 bg-surface px-4 py-3 text-sm"
                    )
                    .children(
                      h.div
                        .class("min-w-0")
                        .children(
                          h.p.class("truncate font-semibold").children(m.name),
                          h.p
                            .class("text-xs text-muted-foreground")
                            .children(
                              m.supplierCode
                                ? `${m.supplierName} · ${m.supplierCode}`
                                : m.supplierName
                            )
                        ),
                      h.span
                        .class(
                          "shrink-0 font-semibold text-warning tabular-nums"
                        )
                        .children(formatQtyWithUnit(m.stockQtyMillis, m.unit))
                    )
                )
              )
          )
      : null,

    h.section
      .class("space-y-2.5")
      .children(
        h.h2
          .class("text-base font-semibold tracking-tight")
          .children("Recent Builds"),
        builds.length === 0
          ? h.p
              .class("text-sm text-muted-foreground")
              .children("No Builds logged yet.")
          : h.ul
              .class("space-y-2")
              .children(...builds.map((b) => renderBuildRow(h, b, model.busy)))
      )
  );
}
