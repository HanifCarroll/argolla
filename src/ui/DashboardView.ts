import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import { toArgentinaDayKey } from "../domain/sales.ts";
import {
  formatDesignCategoryLabel,
  formatMoneyMicros,
  formatQtyWithUnit,
  type BuildRecord,
  type DesignForecast,
} from "../domain/types.ts";
import { AppRoute } from "../routes.ts";
import { ds } from "./designSystem.ts";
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

export const renderForecastPriceCell = (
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
  const parsedQty = Number(buildQtyStr);
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;
  const hasRecipe = forecast.recipeLineCount > 0;
  const canLog =
    Number.isSafeInteger(parsedQty) &&
    parsedQty > 0 &&
    hasRecipe &&
    forecast.canBuild >= validQty &&
    !model.busy;

  const id = `forecast-${forecast.designId}`;
  const available = forecast.canBuild > 0;
  const shortage = hasRecipe
    ? `Falta: ${forecast.bottleneckMaterialNames.join(", ")}`
    : "Sin materiales cargados";
  const status = available ? `Podés armar ${forecast.canBuild}` : shortage;
  return h.article
    .key(forecast.designId)
    .class(
      "flex items-center gap-2 rounded-2xl border border-border bg-surface p-3"
    )
    .children(
      h.button
        .attr("type", "button")
        .attr("popovertarget", id)
        .class("flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left")
        .children(
          forecast.coverPhotoUrl
            ? h.img
                .attr("src", forecast.coverPhotoUrl)
                .attr("alt", "")
                .class("size-12 shrink-0 rounded-xl object-cover")
            : null,
          h.span
            .class("min-w-0")
            .children(
              h.span
                .class("block font-semibold break-words")
                .children(forecast.designName),
              h.span
                .class(
                  available
                    ? "block text-sm text-success"
                    : "block text-xs text-muted-foreground"
                )
                .children(status)
            )
        ),
      available
        ? Button(h, {
            props: { disabled: model.busy },
            onPress: AppMessage.RequestedLogBuild({
              designId: forecast.designId,
              quantityBuilt: 1,
            }),
          })
            .attr("aria-label", `Hice 1 · ${forecast.designName}`)
            .class(`${ds.btn.primaryPill} min-h-11 shrink-0`)
            .children("Hice 1")
        : h.button
            .attr("type", "button")
            .attr("popovertarget", id)
            .class(`${ds.btn.link} min-h-11`)
            .children("Ver"),
      h.div
        .attr("popover", "auto")
        .attr("id", id)
        .attr("role", "dialog")
        .attr("aria-label", forecast.designName)
        .class(
          "fixed inset-x-0 top-auto bottom-0 mx-auto max-h-[88dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-3xl bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-foreground shadow-xl backdrop:bg-black/40 sm:inset-y-0 sm:my-auto sm:rounded-3xl"
        )
        .children(
          h.div
            .class("flex items-center justify-between gap-3")
            .children(
              h.h2.class("font-semibold").children(forecast.designName),
              h.button
                .attr("type", "button")
                .attr("popovertarget", id)
                .attr("popovertargetaction", "hide")
                .class(`${ds.btn.link} min-h-11`)
                .children("Cerrar")
            ),
          h.p
            .class("text-sm")
            .children(
              `${formatDesignCategoryLabel(forecast.category)} · ${status}`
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

          ...forecast.lines.map((line) =>
            h.p
              .class("text-sm")
              .children(
                `${line.materialName} · ${formatQtyWithUnit(
                  line.qtyPerUnitMillis,
                  line.unit
                )} por pieza · ${formatQtyWithUnit(
                  line.stockQtyMillis,
                  line.unit
                )} disponibles`
              )
          ),
          Button(h, {
            props: { disabled: model.busy },
            onPress: AppMessage.LinkedDesign({ designId: forecast.designId }),
          })
            .class(`${ds.btn.link} min-h-11`)
            .children(hasRecipe ? "Ver modelo" : "Cargar materiales"),
          available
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
                      .attr(
                        "aria-label",
                        `Cuántos ${forecast.designName} hiciste`
                      )
                      .class(
                        "min-h-11 w-12 bg-transparent text-center text-base font-semibold tabular-nums"
                      ),
                    Button(h, {
                      props: {
                        disabled:
                          model.busy ||
                          validQty >= Math.max(1, forecast.canBuild),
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
                  props: { disabled: !canLog },
                  onPress: AppMessage.RequestedLogBuild({
                    designId: forecast.designId,
                    quantityBuilt: validQty,
                  }),
                })
                  .attr("popovertarget", id)
                  .attr("popovertargetaction", "hide")
                  .class(
                    `min-h-11 flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                      canLog
                        ? "bg-primary text-primary-foreground hover:opacity-95"
                        : "cursor-not-allowed bg-muted text-muted-foreground"
                    }`
                  )
                  .children(canLog ? `Hice ${validQty}` : "Revisá la cantidad")
              )
            : null
        )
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
              `${formatMoneyMicros(build.totalCostMicros)} en insumos · ${toArgentinaDayKey(build.builtAt)}`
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

const renderHistory = (h: Html.H<AppMessage>, model: ViewModel) => {
  const builds = [...model.workspace.recentBuilds, ...model.olderBuilds];
  const last = builds.at(-1);
  return builds.length > 0
    ? h.section.class("space-y-2.5").children(
        h.h2
          .class("text-base font-semibold tracking-tight")
          .children("Hechos hace poco"),
        builds.length > 3
          ? Button(h, {
              props: { disabled: false },
              onPress: AppMessage.ToggledBuildHistory(),
            })
              .class(`${ds.btn.link} min-h-11`)
              .children(model.showHistory ? "Ver menos" : "Ver todo")
          : null,
        h.ul
          .class("space-y-2")
          .children(
            ...(model.showHistory ? builds : builds.slice(0, 3)).map((b) =>
              renderBuildRow(h, b, model.busy)
            )
          ),
        model.showHistory && last && !model.historyEnd && builds.length >= 25
          ? Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.RequestedOlderBuilds({
                builtAt: last.builtAt,
                id: last.id,
              }),
            })
              .class(ds.btn.soft)
              .children("Ver anteriores")
          : null
      )
    : null;
};
export function renderDashboardView(h: Html.H<AppMessage>, model: ViewModel) {
  const { forecasts, materials } = model.workspace;
  const readyDesigns = forecasts.filter((f) => f.canBuild > 0).length;
  const hasReadyRecipe = forecasts.some((f) => f.recipeLineCount > 0);
  const lowStock = model.workspace.lowStockMaterials;
  const showSetupCard =
    materials.length === 0 || forecasts.length === 0 || !hasReadyRecipe;

  const missing = readyDesigns === 0 || model.showMissing;
  const visible = forecasts.filter((f) =>
    missing ? f.canBuild === 0 : f.canBuild > 0
  );
  return h.div.class("space-y-4").children(
    h.div.class("flex items-center justify-between gap-2").children(
      h.h1
        .class("text-xl font-semibold tracking-tight")
        .children("Qué podés armar"),
      hasReadyRecipe
        ? Button(h, {
            props: { disabled: model.busy },
            onPress: AppMessage.OpenedSupplies({ view: "planner" }),
          })
            .class(`${ds.btn.link} min-h-11`)
            .children("Lista de compras")
        : null
    ),
    showSetupCard
      ? renderGettingStartedCard(h, materials.length > 0, hasReadyRecipe)
      : null,
    forecasts.length
      ? h.div.class(ds.segmented.track2).children(
          ...[false, true].map((value) =>
            Button(h, {
              props: { disabled: !value && readyDesigns === 0 },
              onPress: AppMessage.SelectedForecasts({ missing: value }),
            })
              .attr("aria-pressed", value === missing ? "true" : "false")
              .class(ds.segmented.item(value === missing))
              .children(
                value
                  ? `Faltantes (${forecasts.length - readyDesigns})`
                  : `Disponibles (${readyDesigns})`
              )
          )
        )
      : null,
    visible.length
      ? h.div
          .class("grid gap-2 sm:grid-cols-2")
          .children(...visible.map((f) => renderForecastCard(h, f, model)))
      : null,
    !visible.length && missing && forecasts.length
      ? h.p.children("Tenés insumos para todos los modelos.")
      : null,
    lowStock.length
      ? Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.OpenedSupplies({ view: "low" }),
        })
          .class(
            "min-h-12 w-full rounded-xl bg-accent px-4 text-left text-sm font-semibold text-primary-text"
          )
          .children(
            `${
              lowStock.length === 1 ? "1 insumo" : `${lowStock.length} insumos`
            } con stock bajo ›`
          )
      : null,
    renderHistory(h, model)
  );
}
