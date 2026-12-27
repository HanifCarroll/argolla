import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import {
  formatDesignCategoryLabel,
  formatMoneyMicros,
  formatQtyWithUnit,
  type BuildRecord,
  type DesignForecast,
} from "../domain/types.ts";
import { AppRoute } from "../routes.ts";
import { makeCheckCircleIcon } from "./icons.ts";
import { AppMessage, type ViewModel } from "./model.ts";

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
          .children("Empezá en 3 pasos simples"),
        h.p
          .class("text-xs text-muted-foreground")
          .children(
            "Cargá tus insumos y materiales una sola vez. Después Warehouse hace las cuentas por vos."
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
                  .children("Cargá tus insumos"),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(
                    "Cadenas, perlas, broches, dónde los comprás y cuánto pagaste."
                  )
              )
            ),
          h.a
            .attr("href", AppRoute.Materials.href())
            .class(
              "inline-flex min-h-10 shrink-0 items-center rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground"
            )
            .children(hasMaterials ? "Ver insumos" : "Agregar insumo")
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
                  .children("Creá un modelo y sus materiales"),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children("Anotá una vez qué lleva armar 1 pieza terminada.")
              )
            ),
          h.a
            .attr("href", AppRoute.Designs.href())
            .class(
              "inline-flex min-h-10 shrink-0 items-center rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold hover:bg-muted"
            )
            .children(hasReadyRecipe ? "Ver modelos" : "Agregar modelo")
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
                    .children("Tocá «Hice 1» cada vez que terminés una pieza"),
                  h.p
                    .class("text-xs text-muted-foreground")
                    .children(
                      "Se descuenta todo del stock automáticamente, y siempre podés tocar Deshacer."
                    )
                )
              )
          )
      )
    );

const renderForecastPriceCell = (
  h: Html.H<AppMessage>,
  label: string,
  priceMicros: number | null,
  marginPct: number | null
) =>
  h.div.children(
    h.span.class("block text-muted-foreground").children(label),
    h.span
      .class("block text-sm font-semibold tabular-nums")
      .children(priceMicros === null ? "—" : formatMoneyMicros(priceMicros)),
    marginPct === null
      ? null
      : h.span
          .class("block text-[11px] text-muted-foreground tabular-nums")
          .children(`Margen ${String(marginPct).replace(".", ",")}%`)
  );

const renderForecastCard = (
  h: Html.H<AppMessage>,
  forecast: DesignForecast,
  model: ViewModel
) => {
  const buildQtyStr = model.buildQuantities[forecast.designId] ?? "1";
  const parsedQty = Math.floor(Number(buildQtyStr));
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;
  const hasRecipe = forecast.recipeLineCount > 0;
  const canLog = hasRecipe && forecast.canBuild >= validQty && !model.busy;

  let badgeClass = "bg-success/15 text-success";
  let badgeText = `Podés armar ${forecast.canBuild}`;
  if (!hasRecipe) {
    badgeClass = "bg-muted text-muted-foreground";
    badgeText = "Faltan los materiales";
  } else if (forecast.canBuild === 0) {
    badgeClass = "bg-danger/15 text-danger";
    badgeText = "Faltan insumos";
  } else if (forecast.canBuild <= 3) {
    badgeClass = "bg-warning/15 text-warning";
    badgeText = `Quedan solo ${forecast.canBuild}`;
  }

  const catLabel = formatDesignCategoryLabel(forecast.category);

  return h.article
    .key(forecast.designId)
    .class(
      "flex flex-col justify-between gap-4 rounded-2xl border border-border bg-surface p-4 shadow-xs"
    )
    .children(
      h.div.class("space-y-2.5").children(
        h.div
          .class("flex items-start justify-between gap-3")
          .children(
            h.div
              .class("flex min-w-0 items-center gap-3")
              .children(
                forecast.coverPhotoUrl
                  ? h.img
                      .attr("src", forecast.coverPhotoUrl)
                      .attr("alt", forecast.designName)
                      .class(
                        "h-12 w-12 shrink-0 rounded-xl border border-border object-cover"
                      )
                  : null,
                h.div
                  .class("min-w-0")
                  .children(
                    h.h3
                      .class("truncate text-base font-semibold tracking-tight")
                      .children(forecast.designName),
                    h.p
                      .class("text-xs text-muted-foreground")
                      .children(
                        forecast.sku
                          ? `${catLabel} · ${forecast.sku}`
                          : catLabel
                      )
                  )
              ),
            h.div
              .class("flex shrink-0 flex-col items-end gap-1")
              .children(
                h.span
                  .class(
                    `rounded-full px-3 py-1 text-xs font-semibold tabular-nums ${badgeClass}`
                  )
                  .children(badgeText),
                forecast.finishedStockQty > 0
                  ? h.span
                      .class(
                        "rounded-full bg-success/12 px-2.5 py-0.5 text-[11px] font-semibold text-success tabular-nums"
                      )
                      .children(`${forecast.finishedStockQty} en stock`)
                  : null
              )
          ),

        h.div
          .class(
            "grid grid-cols-3 gap-2 rounded-xl bg-muted/60 px-3 py-2.5 text-xs"
          )
          .children(
            h.div.children(
              h.span.class("block text-muted-foreground").children("Costo"),
              h.span
                .class("text-sm font-semibold tabular-nums")
                .children(formatMoneyMicros(forecast.unitCostMicros))
            ),
            renderForecastPriceCell(
              h,
              "Venta a local",
              forecast.wholesalePriceMicros,
              forecast.wholesaleMarginPct
            ),
            renderForecastPriceCell(
              h,
              "Venta directa",
              forecast.retailPriceMicros,
              forecast.grossMarginPct
            )
          ),

        forecast.bottleneckMaterialNames.length > 0
          ? h.p
              .class("text-xs text-muted-foreground")
              .children(
                `Se acaba primero: ${forecast.bottleneckMaterialNames.join(", ")}`
              )
          : h.p
              .class("text-xs text-muted-foreground")
              .children(
                "Cargá sus materiales en Modelos para ver cuántas podés armar."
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
                    `Restar cantidad de ${forecast.designName}`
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
                  .attr("aria-label", `Cuántos ${forecast.designName} hiciste`)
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
                    `Sumar cantidad de ${forecast.designName}`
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
                forecast.canBuild === 0 ? "Sin insumos" : `Hice ${validQty}`
              )
          )
        : h.a
            .attr("href", AppRoute.Designs.href())
            .class(
              "inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
            )
            .children("Cargar materiales")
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
                    .children("Deshecho")
                : null
            ),
          h.p
            .class("text-xs text-muted-foreground tabular-nums")
            .children(
              `${formatMoneyMicros(build.totalCostMicros)} en insumos · ${build.builtAt.slice(0, 10)}`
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
            .children("Deshacer")
    );
};

export function renderDashboardView(h: Html.H<AppMessage>, model: ViewModel) {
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
                  .children("Listos para armar"),
                h.p
                  .class("mt-1 text-2xl font-bold tabular-nums")
                  .children(`${readyDesigns}/${forecasts.length}`)
              ),
            h.div
              .class("rounded-2xl border border-border bg-surface p-3.5 sm:p-4")
              .children(
                h.p
                  .class("text-xs text-muted-foreground")
                  .children("Stock bajo"),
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
                  .children("Hechos hace poco"),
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
            .children("Qué podés armar"),
          h.p
            .class("text-xs text-muted-foreground")
            .children(
              "Tocá «Hice 1» cuando terminés una pieza para descontar sus insumos automáticamente."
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
              .children(
                model.batchPlanOpen ? "Ocultar lista" : "Lista de compras"
              )
          : null
      ),

      model.batchPlanOpen
        ? h.div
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
                ? h.p
                    .class("text-xs text-muted-foreground")
                    .children("Primero creá un modelo y sus materiales.")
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
                            : `Faltan comprar ${model.batchPlanResult.shortfalls.length} insumos · Aprox. ${formatMoneyMicros(model.batchPlanResult.totalEstimatedRestockCostMicros)}`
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
              .children("Stock bajo — reponer pronto"),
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
                                ? `${m.supplierName} · Cód: ${m.supplierCode}`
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
              .children("Hechos hace poco"),
            h.ul
              .class("space-y-2")
              .children(...builds.map((b) => renderBuildRow(h, b, model.busy)))
          )
      : null
  );
}
