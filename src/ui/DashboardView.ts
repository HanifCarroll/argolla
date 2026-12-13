import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import {
  formatMoneyMicros,
  formatQtyWithUnit,
  type BuildRecord,
  type DesignForecast,
} from "../domain/types.ts";
import { AppRoute } from "../routes.ts";
import { makeCheckCircleIcon } from "./icons.ts";
import { AppMessage, type AppModel } from "./model.ts";

const stepClass = (done: boolean): string =>
  `flex items-center justify-between gap-3 rounded-xl border p-3.5 ${
    done ? "border-success/35 bg-success/10" : "border-border bg-background"
  }`;

const renderGettingStartedCard = (
  h: Html.H<AppMessage>,
  hasMaterials: boolean,
  hasReadyRecipe: boolean
) =>
  h.section
    .class(
      "space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-xs sm:p-5"
    )
    .children(
      h.div.children(
        h.h2
          .class("text-base font-semibold")
          .children("Get started in 3 quick steps"),
        h.p
          .class("text-xs text-muted-foreground")
          .children(
            "Set up your supplies and recipes once. Clasp does the math after that."
          )
      ),
      h.div.class("space-y-2.5").children(
        h.div.class(stepClass(hasMaterials)).children(
          h.div
            .class("flex items-center gap-3")
            .children(
              hasMaterials
                ? makeCheckCircleIcon(h, "h-5 w-5 shrink-0 text-success")
                : h.span
                    .class(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
                    )
                    .children("1"),
              h.div.children(
                h.p
                  .class("text-sm font-semibold")
                  .children("Add your supplies"),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(
                    "Chains, pearls, clasps, where you buy them, and what you paid."
                  )
              )
            ),
          h.a
            .attr("href", AppRoute.Materials.href())
            .class(
              "inline-flex min-h-10 shrink-0 items-center rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground"
            )
            .children(hasMaterials ? "View supplies" : "Add supply")
        ),
        h.div.class(stepClass(hasReadyRecipe)).children(
          h.div
            .class("flex items-center gap-3")
            .children(
              hasReadyRecipe
                ? makeCheckCircleIcon(h, "h-5 w-5 shrink-0 text-success")
                : h.span
                    .class(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground"
                    )
                    .children("2"),
              h.div.children(
                h.p
                  .class("text-sm font-semibold")
                  .children("Add a piece you make & its recipe"),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(
                    "Measure 1 finished piece once so we know which supplies it uses."
                  )
              )
            ),
          h.a
            .attr("href", AppRoute.Designs.href())
            .class(
              "inline-flex min-h-10 shrink-0 items-center rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold hover:bg-muted"
            )
            .children(hasReadyRecipe ? "View designs" : "Add design")
        ),
        h.div
          .class(stepClass(false))
          .children(
            h.div
              .class("flex items-center gap-3")
              .children(
                h.span
                  .class(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground"
                  )
                  .children("3"),
                h.div.children(
                  h.p
                    .class("text-sm font-semibold")
                    .children('Tap "I made 1" whenever you finish a piece'),
                  h.p
                    .class("text-xs text-muted-foreground")
                    .children(
                      "Your stock updates automatically, and you can always tap Undo."
                    )
                )
              )
          )
      )
    );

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
  let badgeText = `Can make ${forecast.canBuild}`;
  if (!hasRecipe) {
    badgeClass = "bg-muted text-muted-foreground";
    badgeText = "Add recipe first";
  } else if (forecast.canBuild === 0) {
    badgeClass = "bg-danger/15 text-danger";
    badgeText = "Need supplies";
  } else if (forecast.canBuild <= 3) {
    badgeClass = "bg-warning/15 text-warning";
    badgeText = `Only ${forecast.canBuild} left`;
  }

  return h.article
    .class(
      "flex flex-col justify-between gap-4 rounded-2xl border border-border bg-surface p-4 shadow-xs"
    )
    .children(
      h.div.class("space-y-2.5").children(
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
                `shrink-0 rounded-full px-3 py-1 text-xs font-semibold tabular-nums ${badgeClass}`
              )
              .children(badgeText)
          ),

        h.div
          .class(
            "grid grid-cols-3 gap-2 rounded-xl bg-muted/60 px-3 py-2.5 text-xs"
          )
          .children(
            h.div.children(
              h.span
                .class("block text-muted-foreground")
                .children("Cost to make"),
              h.span
                .class("text-sm font-semibold tabular-nums")
                .children(formatMoneyMicros(forecast.unitCostMicros))
            ),
            h.div.children(
              h.span
                .class("block text-muted-foreground")
                .children("Sell price"),
              h.span
                .class("text-sm font-semibold tabular-nums")
                .children(
                  forecast.retailPriceMicros === null
                    ? "—"
                    : formatMoneyMicros(forecast.retailPriceMicros)
                )
            ),
            h.div.children(
              h.span.class("block text-muted-foreground").children("Profit"),
              h.span
                .class("text-sm font-semibold tabular-nums")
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
                `Runs out first: ${forecast.bottleneckMaterialNames.join(", ")}`
              )
          : h.p
              .class("text-xs text-muted-foreground")
              .children(
                "Add its supplies in Designs to see how many you can make."
              )
      ),

      hasRecipe
        ? h.div.class("flex items-center gap-2 pt-1").children(
            h.div
              .class(
                "flex items-center rounded-xl border border-border bg-background"
              )
              .children(
                Button(h, {
                  props: { disabled: model.busy || validQty <= 1 },
                  onPress: AppMessage.SteppedBuildQty({
                    designId: forecast.designId,
                    delta: -1,
                  }),
                })
                  .attr(
                    "aria-label",
                    `Decrease count for ${forecast.designName}`
                  )
                  .class(
                    "min-h-11 min-w-11 text-base font-bold hover:bg-muted disabled:opacity-40"
                  )
                  .children("−"),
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
                  .attr("aria-label", `How many ${forecast.designName} made`)
                  .class(
                    "min-h-11 w-12 bg-transparent text-center text-base font-semibold tabular-nums"
                  ),
                Button(h, {
                  props: {
                    disabled:
                      model.busy || validQty >= Math.max(1, forecast.canBuild),
                  },
                  onPress: AppMessage.SteppedBuildQty({
                    designId: forecast.designId,
                    delta: 1,
                  }),
                })
                  .attr(
                    "aria-label",
                    `Increase count for ${forecast.designName}`
                  )
                  .class(
                    "min-h-11 min-w-11 text-base font-bold hover:bg-muted disabled:opacity-40"
                  )
                  .children("+")
              ),
            Button(h, {
              props: { disabled: !canLog, focusableWhenDisabled: true },
              onPress: AppMessage.RequestedLogBuild({
                designId: forecast.designId,
                quantityBuilt: validQty,
              }),
            })
              .class(
                `min-h-11 flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                  canLog
                    ? "bg-primary text-primary-foreground hover:opacity-95"
                    : "cursor-not-allowed bg-muted text-muted-foreground"
                }`
              )
              .children(
                forecast.canBuild === 0
                  ? "Out of supplies"
                  : `I made ${validQty}`
              )
          )
        : h.a
            .attr("href", AppRoute.Designs.href())
            .class(
              "inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
            )
            .children("Add Recipe")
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
              `${formatMoneyMicros(build.totalCostMicros)} supplies · ${build.builtAt.slice(0, 10)}`
            )
        ),
      isVoided
        ? null
        : Button(h, {
            props: { disabled: busy, focusableWhenDisabled: true },
            onPress: AppMessage.RequestedVoidBuild({ buildId: build.id }),
          })
            .class(
              "min-h-10 shrink-0 rounded-xl border border-border px-3.5 py-2 text-xs font-semibold hover:bg-muted"
            )
            .children("Undo")
    );
};

export function renderDashboardView(h: Html.H<AppMessage>, model: AppModel) {
  const { forecasts, materials } = model.workspace;
  const readyDesigns = forecasts.filter((f) => f.canBuild > 0).length;
  const hasReadyRecipe = forecasts.some((f) => f.recipeLineCount > 0);
  const lowStock = model.workspace.lowStockMaterials;
  const builds = model.workspace.recentBuilds;
  const showSetupCard =
    materials.length === 0 || forecasts.length === 0 || !hasReadyRecipe;

  return h.div.class("space-y-6").children(
    showSetupCard
      ? renderGettingStartedCard(h, materials.length > 0, hasReadyRecipe)
      : null,

    materials.length > 0 || forecasts.length > 0
      ? h.section
          .class("grid grid-cols-3 gap-3")
          .children(
            h.div
              .class("rounded-2xl border border-border bg-surface p-3.5 sm:p-4")
              .children(
                h.p
                  .class("text-xs text-muted-foreground")
                  .children("Ready to make"),
                h.p
                  .class("mt-1 text-2xl font-bold tabular-nums")
                  .children(`${readyDesigns}/${forecasts.length}`)
              ),
            h.div
              .class("rounded-2xl border border-border bg-surface p-3.5 sm:p-4")
              .children(
                h.p
                  .class("text-xs text-muted-foreground")
                  .children("Running low"),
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
                  .children("Made recently"),
                h.p
                  .class("mt-1 text-2xl font-bold tabular-nums")
                  .children(
                    String(builds.filter((b) => b.status === "active").length)
                  )
              )
          )
      : null,

    h.section.class("space-y-3").children(
      h.div.class("flex items-center justify-between gap-3").children(
        h.div.children(
          h.h1
            .class("text-lg font-semibold tracking-tight sm:text-xl")
            .children("What you can make"),
          h.p
            .class("text-xs text-muted-foreground")
            .children(
              'Tap "I made 1" when you finish a piece to take its supplies out of stock automatically.'
            )
        ),
        hasReadyRecipe
          ? Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ToggledBatchPlanner(),
            })
              .class(
                "min-h-10 shrink-0 rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold hover:bg-muted"
              )
              .children(model.batchPlanOpen ? "Hide list" : "Shopping List")
          : null
      ),

      model.batchPlanOpen
        ? h.div
            .class("space-y-4 rounded-2xl border border-border bg-surface p-4")
            .children(
              h.div.children(
                h.h2
                  .class("text-sm font-semibold")
                  .children("Market & Restock Shopping List"),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(
                    "Type how many of each piece you want to make and we'll list everything you need to buy by store."
                  )
              ),
              forecasts.length === 0
                ? h.p
                    .class("text-xs text-muted-foreground")
                    .children("Add a design and its recipe first.")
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
                              "min-h-10 w-20 rounded-lg border border-border bg-background px-2 text-center text-base tabular-nums"
                            )
                        )
                    )
                  ),
              Button(h, {
                props: { disabled: model.busy },
                onPress: AppMessage.RequestedComputeBatchPlan(),
              })
                .class(
                  "min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-95"
                )
                .children("Show what to buy"),

              model.batchPlanResult
                ? h.div
                    .class("space-y-2 rounded-xl bg-muted/60 p-3 text-xs")
                    .children(
                      h.p
                        .class("text-sm font-semibold tabular-nums")
                        .children(
                          model.batchPlanResult.canFulfillAll
                            ? `You already have everything in stock! Material cost: ${formatMoneyMicros(model.batchPlanResult.totalBuildCostMicros)}`
                            : `Need to buy ${model.batchPlanResult.shortfalls.length} items · About ${formatMoneyMicros(model.batchPlanResult.totalEstimatedRestockCostMicros)}`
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
                                `${s.supplierName}${s.supplierCode ? ` (Code: ${s.supplierCode})` : ""} — ${s.materialName}`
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

      forecasts.length > 0
        ? h.div
            .class("grid gap-3 sm:grid-cols-2")
            .children(...forecasts.map((f) => renderForecastCard(h, f, model)))
        : null
    ),

    lowStock.length > 0
      ? h.section
          .class("space-y-2.5")
          .children(
            h.h2
              .class("text-base font-semibold tracking-tight")
              .children("Running low — restock soon"),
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
                                ? `${m.supplierName} · Code: ${m.supplierCode}`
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

    builds.length > 0
      ? h.section
          .class("space-y-2.5")
          .children(
            h.h2
              .class("text-base font-semibold tracking-tight")
              .children("Recently made"),
            h.ul
              .class("space-y-2")
              .children(...builds.map((b) => renderBuildRow(h, b, model.busy)))
          )
      : null
  );
}
