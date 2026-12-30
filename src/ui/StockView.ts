import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";
import { Option } from "effect";

import {
  LAST_3_MONTHS_FILTER,
  computeCumulativeProfitCurve,
  computeFilteredSoldUnitsFromRollups,
  computeSalesOverviewFromRollups,
  formatArgentinePercent,
  formatSaleDateGroupLabel,
  listAvailableSaleMonthsFromRollups,
  resolveAllowedMonthSet,
  toArgentinaDayKey,
  toArgentinaMonthKey,
  toDesignSalesMap,
  type CumulativeProfitPoint,
} from "../domain/sales.ts";
import {
  MAX_NAME_LEN,
  MAX_NOTES_LEN,
  SHOP_EXPENSE_CATEGORY_LABELS,
  formatDesignCategoryLabel,
  formatMoneyMicros,
  type CommissionRecord,
  type DesignWithRecipe,
  type SaleRecord,
} from "../domain/types.ts";
import { AppRoute } from "../routes.ts";
import { ds, renderSearchField } from "./designSystem.ts";
import {
  AppMessage,
  normalizeSearchText,
  parseStrictPositiveInt,
  toCostMicrosChecked,
  type SalesChannelFilter,
  type ViewModel,
} from "./model.ts";
import { hasStaleRefresh, renderModalErrorBanner } from "./SalesModals.ts";
import { renderRequiredLabel } from "./shared.ts";

export {
  renderCommissionModal,
  renderExpenseModal,
  renderLocalTransferModal,
} from "./SalesModals.ts";

const MONTH_LABELS_ES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
] as const;

const formatMonthKeyLabel = (monthKey: string): string => {
  const parts = monthKey.split("-");
  const year = parts[0] ?? "";
  const monthIdx = Number(parts[1] ?? "0") - 1;
  const monthName =
    monthIdx >= 0 && monthIdx < 12 ? (MONTH_LABELS_ES[monthIdx] ?? "") : "";
  return monthName && year ? `${monthName} ${year}` : monthKey;
};

const formatPeriodBadge = (
  periodKey: string,
  currentMonthKey: string
): string => {
  if (!periodKey) return "Acumulado total";
  if (periodKey === LAST_3_MONTHS_FILTER) return "Últimos 3 meses";
  if (periodKey === currentMonthKey) {
    return formatMonthKeyLabel(periodKey);
  }
  return formatMonthKeyLabel(periodKey);
};

const renderStockBadge = (h: Html.H<AppMessage>, qty: number) =>
  qty > 0
    ? h.span
        .class(
          "inline-flex shrink-0 items-center rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-foreground tabular-nums"
        )
        .children(`${qty} en taller`)
    : h.span
        .class(
          "inline-flex shrink-0 items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums"
        )
        .children("Sin stock");

const buildProfitChartGeometry = (
  curve: ReadonlyArray<CumulativeProfitPoint>
) => {
  const width = 300;
  const height = 60;
  const padX = 6;
  const padTop = 8;
  const padBottom = 8;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const values = curve.map((pt) => pt.cumulativeProfitMicros);
  const minVal = Math.min(0, ...values);
  const maxVal = Math.max(1, ...values);
  const span = Math.max(1, maxVal - minVal);

  const coords = curve.map((pt, idx) => {
    const x =
      curve.length === 1
        ? width - padX
        : padX + (idx / (curve.length - 1)) * innerW;
    const ratio = (pt.cumulativeProfitMicros - minVal) / span;
    const y = padTop + (1 - ratio) * innerH;
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, pt };
  });

  const baseY =
    Math.round((padTop + (1 - (0 - minVal) / span) * innerH) * 10) / 10;
  const [startCoord] = coords;
  const lastCoord = coords.at(-1);
  const linePath =
    coords.length === 1 && lastCoord
      ? `M ${padX} ${baseY} L ${lastCoord.x} ${lastCoord.y}`
      : coords
          .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x} ${c.y}`)
          .join(" ");

  let areaPath = "";
  if (coords.length === 1 && lastCoord) {
    areaPath = `M ${padX} ${baseY} L ${lastCoord.x} ${lastCoord.y} L ${lastCoord.x} ${baseY} Z`;
  } else if (startCoord && lastCoord) {
    areaPath = `${linePath} L ${lastCoord.x} ${baseY} L ${startCoord.x} ${baseY} Z`;
  }

  return {
    width,
    height,
    padX,
    baseY,
    startCoord,
    lastCoord,
    linePath,
    areaPath,
  };
};

const renderCumulativeProfitChart = (
  h: Html.H<AppMessage>,
  curve: ReadonlyArray<CumulativeProfitPoint>
) => {
  if (curve.length === 0) {
    return h.p
      .class("pt-1 text-xs text-muted-foreground")
      .children(
        "Cuando registres ventas vas a ver cómo se acumula tu ganancia."
      );
  }

  const {
    width,
    height,
    padX,
    baseY,
    startCoord,
    lastCoord,
    linePath,
    areaPath,
  } = buildProfitChartGeometry(curve);
  const finalProfit = lastCoord?.pt.cumulativeProfitMicros ?? 0;
  const isPositive = finalProfit >= 0;
  const toneClass = isPositive ? "text-success" : "text-danger";
  const midPoint =
    curve.length >= 3 ? curve[Math.floor(curve.length / 2)] : null;

  return h.div.class("space-y-1.5 border-t border-border pt-3").children(
    h.div
      .class("flex items-center justify-between text-[11px] tabular-nums")
      .children(
        h.span
          .class("font-medium text-muted-foreground")
          .children("Evolución ganancia neta"),
        h.span
          .class(`font-semibold ${toneClass}`)
          .children(formatSignedMoney(finalProfit))
      ),
    h.svg
      .attr("viewBox", `0 0 ${width} ${height}`)
      .attr("aria-hidden", "true")
      .class(`h-15 w-full overflow-visible ${toneClass}`)
      .children(
        h.line
          .attr("x1", String(padX))
          .attr("y1", String(baseY))
          .attr("x2", String(width - padX))
          .attr("y2", String(baseY))
          .attr("stroke", "currentColor")
          .attr("stroke-opacity", "0.18")
          .attr("stroke-width", "1"),
        areaPath
          ? h.path
              .attr("d", areaPath)
              .attr("fill", "currentColor")
              .attr("fill-opacity", "0.14")
          : null,
        h.path
          .attr("d", linePath)
          .attr("fill", "none")
          .attr("stroke", "currentColor")
          .attr("stroke-width", "2.2")
          .attr("stroke-linecap", "round")
          .attr("stroke-linejoin", "round"),
        lastCoord
          ? h.circle
              .attr("cx", String(lastCoord.x))
              .attr("cy", String(lastCoord.y))
              .attr("r", "3.5")
              .attr("fill", "currentColor")
          : null
      ),
    h.div
      .class(
        "flex items-center justify-between text-[10px] text-muted-foreground tabular-nums"
      )
      .children(
        h.span.children(startCoord?.pt.shortLabel ?? ""),
        midPoint ? h.span.children(midPoint.shortLabel) : null,
        h.span.children(
          curve.length > 1
            ? (lastCoord?.pt.shortLabel ?? "")
            : "Último registro"
        )
      )
  );
};

const formatChannelSubtitle = (
  units: number,
  marginPct: number | null
): string => {
  if (units <= 0) return "Sin ventas";
  const unitWord = units === 1 ? "pieza" : "piezas";
  if (marginPct === null) return `${units} ${unitWord}`;
  return `${units} ${unitWord} · ${formatArgentinePercent(marginPct)}`;
};

const formatSignedMoney = (micros: number): string =>
  `${micros > 0 ? "+" : ""}${formatMoneyMicros(micros)}`;

const heroNetProfitTone = (
  soldCount: number,
  extraExpensesMicros: number,
  netPositive: boolean
): string => {
  if (soldCount === 0 && extraExpensesMicros === 0) return "text-foreground";
  return netPositive ? "text-success" : "text-danger";
};

const renderChannelProfitSplit = (
  h: Html.H<AppMessage>,
  summary: ReturnType<typeof computeSalesOverviewFromRollups>
) =>
  h.div
    .class("grid grid-cols-2 gap-2.5 pt-0.5")
    .children(
      h.div
        .class("rounded-xl border border-primary/20 bg-accent/60 p-3")
        .children(
          h.p
            .class("text-[11px] font-semibold text-accent-foreground")
            .children("Venta directa"),
          h.p
            .class(
              `mt-0.5 text-base font-bold tracking-tight tabular-nums ${
                summary.directProfitMicros >= 0
                  ? "text-foreground"
                  : "text-danger"
              }`
            )
            .children(formatSignedMoney(summary.directProfitMicros)),
          h.p
            .class("mt-0.5 text-[11px] text-muted-foreground tabular-nums")
            .children(
              formatChannelSubtitle(
                summary.directUnits,
                summary.directMarginPct
              )
            )
        ),
      h.div
        .class("rounded-xl border border-border bg-background p-3")
        .children(
          h.p
            .class("text-[11px] font-semibold text-muted-foreground")
            .children("Venta a local"),
          h.p
            .class(
              `mt-0.5 text-base font-bold tracking-tight tabular-nums ${
                summary.wholesaleProfitMicros >= 0
                  ? "text-foreground"
                  : "text-danger"
              }`
            )
            .children(formatSignedMoney(summary.wholesaleProfitMicros)),
          h.p
            .class("mt-0.5 text-[11px] text-muted-foreground tabular-nums")
            .children(
              formatChannelSubtitle(
                summary.wholesaleUnits,
                summary.wholesaleMarginPct
              )
            )
        )
    );

const renderHeroNetProfitCard = (
  h: Html.H<AppMessage>,
  summary: ReturnType<typeof computeSalesOverviewFromRollups>,
  curve: ReadonlyArray<CumulativeProfitPoint>,
  periodLabel: string
) => {
  const netPositive = summary.netProfitMicros >= 0;
  const cashPositive = summary.cashBalanceMicros >= 0;
  const headlineTone = heroNetProfitTone(
    summary.soldCount,
    summary.extraExpensesMicros,
    netPositive
  );

  return h.section.class(`${ds.card.base} space-y-3.5 p-4 sm:p-5`).children(
    h.div
      .class("space-y-1")
      .children(
        h.div
          .class("flex flex-wrap items-center justify-between gap-2")
          .children(
            h.p
              .class("text-xs font-medium text-muted-foreground")
              .children(`Ganancia neta · ${periodLabel}`),
            summary.netMarginPct === null
              ? null
              : h.span
                  .class(
                    `rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                      netPositive
                        ? "bg-success/12 text-success"
                        : "bg-danger/12 text-danger"
                    }`
                  )
                  .children(
                    `${formatArgentinePercent(summary.netMarginPct)} margen`
                  )
          ),
        h.p
          .class(
            `text-3xl font-bold tracking-tight tabular-nums ${headlineTone}`
          )
          .children(formatSignedMoney(summary.netProfitMicros))
      ),

    h.div
      .class("space-y-1.5 border-t border-border pt-3 text-xs tabular-nums")
      .children(
        h.div
          .class("flex items-center justify-between gap-2")
          .children(
            h.span
              .class("text-muted-foreground")
              .children(
                `Facturado (${summary.soldUnits} ${summary.soldUnits === 1 ? "pieza" : "piezas"})`
              ),
            h.span
              .class("font-semibold text-foreground")
              .children(formatMoneyMicros(summary.soldRevenueMicros))
          ),
        h.div
          .class("flex items-center justify-between gap-2")
          .children(
            h.span.class("text-muted-foreground").children("− Insumos usados"),
            h.span
              .class("font-medium text-muted-foreground")
              .children(`−${formatMoneyMicros(summary.soldCostMicros)}`)
          ),
        summary.extraExpensesMicros > 0
          ? h.div
              .class("flex items-center justify-between gap-2")
              .children(
                h.span
                  .class("text-muted-foreground")
                  .children("− Gastos extras"),
                h.span
                  .class("font-medium text-muted-foreground")
                  .children(
                    `−${formatMoneyMicros(summary.extraExpensesMicros)}`
                  )
              )
          : null
      ),

    renderCumulativeProfitChart(h, curve),
    renderChannelProfitSplit(h, summary),

    summary.materialPurchasesMicros > 0 ||
      summary.soldRevenueMicros > 0 ||
      summary.extraExpensesMicros > 0
      ? h.div
          .class(
            "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border bg-background px-3 py-2 text-xs tabular-nums"
          )
          .children(
            h.span
              .class("text-muted-foreground")
              .children(
                `Compras de insumos: ${formatMoneyMicros(summary.materialPurchasesMicros)}`
              ),
            h.span
              .class(
                `font-semibold ${cashPositive ? "text-success" : "text-muted-foreground"}`
              )
              .children(
                `Caja: ${formatSignedMoney(summary.cashBalanceMicros)}`
              ),
            h.span
              .class("w-full text-[11px] text-muted-foreground")
              .children(
                "Caja = facturado menos compras de insumos y gastos del período."
              )
          )
      : null
  );
};

const renderLocalConsignmentSection = (
  h: Html.H<AppMessage>,
  localEntries: ReadonlyArray<DesignWithRecipe>,
  summary: ReturnType<typeof computeSalesOverviewFromRollups>,
  busy: boolean
) =>
  h.section.class("space-y-2.5").children(
    h.div.class("flex flex-wrap items-center justify-between gap-2").children(
      h.div.children(
        h.h2
          .class("text-base font-semibold tracking-tight text-foreground")
          .children(`En el local (${summary.localStockUnits})`),
        h.p
          .class("text-xs text-muted-foreground tabular-nums")
          .children(
            summary.localStockUnits > 0
              ? `${formatMoneyMicros(summary.localStockValueMicros)} en consignación · cobrás cuando se venden`
              : "Dejá piezas en consignación y marcá «Se vendió» cuando te avisen."
          )
      ),
      Button(h, {
        props: { disabled: busy || summary.inStockUnits <= 0 },
        onPress: AppMessage.OpenedLocalTransferModal({
          direction: "to_local",
          designId: null,
        }),
      })
        .class(`${ds.btn.soft} min-h-9 px-3.5 text-xs disabled:opacity-40`)
        .children("+ Llevar al local")
    ),

    localEntries.length === 0
      ? h.div
          .class(
            `${ds.card.empty} p-4 text-center text-xs text-muted-foreground`
          )
          .children(
            summary.inStockUnits > 0
              ? "Todavía no dejaste piezas en el local. Tocá «+ Llevar al local» para mover un lote desde tu taller."
              : "Cuando armes piezas en taller podés llevarlas al local en consignación."
          )
      : h.div.class("space-y-2").children(
          ...localEntries.map((entry) => {
            const [coverPhoto] = entry.photos;
            const localQty = entry.design.localStockQty;
            const localPriceLabel =
              entry.design.wholesalePriceMicros === null
                ? `Costo ${formatMoneyMicros(entry.unitCostMicros)}`
                : `${formatMoneyMicros(entry.design.wholesalePriceMicros)} c/u`;

            return h.article
              .key(`local-${entry.design.id}`)
              .class(
                `${ds.card.base} flex flex-wrap items-center justify-between gap-3 p-3.5`
              )
              .children(
                h.div
                  .class("flex min-w-0 items-center gap-3")
                  .children(
                    coverPhoto
                      ? h.img
                          .attr("src", coverPhoto.url)
                          .attr("alt", entry.design.name)
                          .class(
                            "h-11 w-11 shrink-0 rounded-xl border border-border object-cover"
                          )
                      : h.div
                          .class(
                            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/60 text-xs font-semibold text-muted-foreground"
                          )
                          .children(
                            formatDesignCategoryLabel(entry.design.category)
                              .slice(0, 2)
                              .toUpperCase()
                          ),
                    h.div
                      .class("min-w-0")
                      .children(
                        h.h3
                          .class(
                            "truncate text-sm font-semibold text-foreground"
                          )
                          .children(entry.design.name),
                        h.p
                          .class(
                            "truncate text-xs text-muted-foreground tabular-nums"
                          )
                          .children(`${localQty} allá · ${localPriceLabel}`)
                      )
                  ),
                h.div.class("flex shrink-0 items-center gap-2").children(
                  Button(h, {
                    props: { disabled: busy },
                    onPress: AppMessage.OpenedLocalTransferModal({
                      direction: "from_local",
                      designId: entry.design.id,
                    }),
                  })
                    .class(`${ds.btn.secondary} min-h-9 px-3 text-xs`)
                    .children("Traer"),
                  Button(h, {
                    props: { disabled: busy },
                    onPress: AppMessage.OpenedSellModal({
                      designId: entry.design.id,
                      stockSource: "local",
                    }),
                  })
                    .class(`${ds.btn.primaryPill} min-h-9 px-3.5 text-xs`)
                    .children("Se vendió")
                )
              );
          })
        )
  );

const renderDesignStockCard = (
  h: Html.H<AppMessage>,
  entry: DesignWithRecipe,
  soldQty: number,
  busy: boolean
) => {
  const [coverPhoto] = entry.photos;
  const catLabel = formatDesignCategoryLabel(entry.design.category);
  const qty = entry.design.finishedStockQty;
  const localQty = entry.design.localStockQty;
  const priceParts: Array<string> = [];
  if (entry.design.wholesalePriceMicros !== null) {
    priceParts.push(
      `Local ${formatMoneyMicros(entry.design.wholesalePriceMicros)}`
    );
  }
  if (entry.design.retailPriceMicros !== null) {
    priceParts.push(
      `Directa ${formatMoneyMicros(entry.design.retailPriceMicros)}`
    );
  }
  if (priceParts.length === 0) {
    priceParts.push(`Costo ${formatMoneyMicros(entry.unitCostMicros)}`);
  }

  const metaParts: Array<string> = [catLabel, `Podés armar ${entry.canBuild}`];
  if (localQty > 0) metaParts.push(`${localQty} en local`);
  if (soldQty > 0)
    metaParts.push(`${soldQty} ${soldQty === 1 ? "vendida" : "vendidas"}`);

  return h.article
    .key(entry.design.id)
    .class(`${ds.card.base} flex flex-col gap-3 p-3.5 sm:p-4`)
    .children(
      h.div
        .class("flex items-start justify-between gap-3")
        .children(
          h.div
            .class("flex min-w-0 items-center gap-3")
            .children(
              coverPhoto
                ? h.img
                    .attr("src", coverPhoto.url)
                    .attr("alt", entry.design.name)
                    .class(
                      "h-12 w-12 shrink-0 rounded-xl border border-border object-cover"
                    )
                : h.div
                    .class(
                      "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/60 text-xs font-semibold text-muted-foreground"
                    )
                    .children(catLabel.slice(0, 2).toUpperCase()),
              h.div
                .class("min-w-0")
                .children(
                  h.h3
                    .class(
                      "truncate text-sm font-semibold tracking-tight sm:text-base"
                    )
                    .children(entry.design.name),
                  h.p
                    .class(
                      "truncate text-xs text-muted-foreground tabular-nums"
                    )
                    .children(metaParts.join(" · "))
                )
            ),
          renderStockBadge(h, qty)
        ),
      h.div
        .class("flex flex-wrap items-center justify-between gap-2 pt-0.5")
        .children(
          h.p
            .class("text-xs font-medium text-muted-foreground tabular-nums")
            .children(priceParts.join(" · ")),
          h.div.class("flex items-center gap-1.5").children(
            Button(h, {
              props: { disabled: busy },
              onPress: AppMessage.OpenedFinishedStockAdjustModal({
                designId: entry.design.id,
              }),
            })
              .class(`${ds.btn.secondary} min-h-9 px-2.5 text-xs`)
              .children("Ajustar"),
            Button(h, {
              props: { disabled: busy || qty <= 0 },
              onPress: AppMessage.OpenedLocalTransferModal({
                direction: "to_local",
                designId: entry.design.id,
              }),
            })
              .class(`${ds.btn.soft} min-h-9 px-3 text-xs disabled:opacity-40`)
              .children("Al local"),
            Button(h, {
              props: { disabled: busy || qty <= 0 },
              onPress: AppMessage.OpenedSellModal({
                designId: entry.design.id,
                stockSource: "studio",
              }),
            })
              .class(
                `${ds.btn.primaryPill} min-h-9 px-3.5 text-xs disabled:opacity-40`
              )
              .children("Vender")
          )
        )
    );
};

const renderCommissionCard = (
  h: Html.H<AppMessage>,
  comm: CommissionRecord,
  busy: boolean,
  isConfirmingCancel: boolean
) => {
  const isReady = comm.status === "ready";
  const costMicros = comm.builtCostMicros ?? comm.estimatedCostMicros;
  const estProfitMicros = comm.totalPriceMicros - costMicros;
  const hasRawMaterials = comm.kind === "catalog" || comm.materials.length > 0;

  return h.article
    .key(comm.id)
    .class(`${ds.card.base} space-y-2.5 p-3.5 sm:p-4`)
    .children(
      h.div
        .class("flex items-start justify-between gap-2")
        .children(
          h.div
            .class("min-w-0 space-y-0.5")
            .children(
              h.p
                .class("truncate text-sm font-semibold text-foreground")
                .children(comm.clientName),
              h.p
                .class("text-sm text-foreground/90")
                .children(
                  comm.quantity > 1
                    ? `${comm.title} × ${comm.quantity}`
                    : comm.title
                )
            ),
          h.span
            .class(
              isReady
                ? "shrink-0 rounded-full bg-success/12 px-2.5 py-0.5 text-[11px] font-semibold text-success"
                : "shrink-0 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-accent-foreground"
            )
            .children(isReady ? "Lista" : "Por armar")
        ),

      h.div
        .class("flex flex-wrap items-center gap-1.5 text-[11px]")
        .children(
          h.span
            .class(
              comm.kind === "custom"
                ? "rounded-full bg-foreground px-2 py-0.5 font-semibold text-surface"
                : "rounded-full bg-muted px-2 py-0.5 font-semibold text-muted-foreground"
            )
            .children(comm.kind === "custom" ? "A medida" : "Modelo catálogo"),
          comm.materials.length > 0
            ? h.span
                .class(
                  "rounded-full bg-muted px-2 py-0.5 text-muted-foreground"
                )
                .children(
                  `${comm.materials.length} ${comm.materials.length === 1 ? "insumo" : "insumos"}`
                )
            : null,
          comm.notes
            ? h.span
                .class("truncate text-xs text-muted-foreground")
                .children(comm.notes)
            : null
        ),

      h.div
        .class(
          "flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5"
        )
        .children(
          h.div
            .class("text-xs tabular-nums")
            .children(
              h.span
                .class("font-semibold text-foreground")
                .children(formatMoneyMicros(comm.totalPriceMicros)),
              h.span.class("mx-1.5 text-muted-foreground").children("·"),
              h.span
                .class(
                  `font-semibold ${estProfitMicros >= 0 ? "text-success" : "text-danger"}`
                )
                .children(
                  `${estProfitMicros >= 0 ? "+" : ""}${formatMoneyMicros(estProfitMicros)} neto`
                )
            ),
          h.div.class("flex items-center gap-2").children(
            Button(h, {
              props: { disabled: busy },
              onPress: AppMessage.RequestedConfirmCancelCommission({
                commissionId: comm.id,
              }),
            })
              .class(
                "min-h-9 rounded-xl px-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-danger disabled:opacity-40"
              )
              .children("Cancelar encargo"),
            isReady
              ? Button(h, {
                  props: { disabled: busy },
                  onPress: AppMessage.RequestedDeliverCommission({
                    commissionId: comm.id,
                  }),
                })
                  .class(
                    "inline-flex min-h-9 items-center justify-center rounded-full bg-success px-3.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40"
                  )
                  .children("Entregar y cobrar")
              : Button(h, {
                  props: { disabled: busy },
                  onPress: AppMessage.RequestedBuildCommission({
                    commissionId: comm.id,
                  }),
                })
                  .class(`${ds.btn.soft} min-h-9 px-3.5 text-xs`)
                  .children(hasRawMaterials ? "Armar" : "Marcar lista")
          )
        ),
      isConfirmingCancel
        ? h.div
            .class(
              "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs"
            )
            .children(
              h.p
                .class("font-medium text-danger")
                .children(
                  comm.materialsDeducted
                    ? "¿Cancelás este encargo? Los insumos descontados vuelven al stock."
                    : "¿Cancelás este encargo?"
                ),
              h.div.class("flex items-center gap-2").children(
                Button(h, {
                  props: { disabled: busy },
                  onPress: AppMessage.DismissedConfirmCancelCommission(),
                })
                  .class(
                    "min-h-9 rounded-lg border border-border bg-surface px-3 font-semibold text-foreground hover:bg-muted"
                  )
                  .children("Mantener encargo"),
                Button(h, {
                  props: { disabled: busy },
                  onPress: AppMessage.RequestedCancelCommission({
                    commissionId: comm.id,
                  }),
                })
                  .class(
                    "min-h-9 rounded-lg bg-danger px-3.5 font-semibold text-white hover:opacity-95"
                  )
                  .children("Sí, cancelar encargo")
              )
            )
        : null
    );
};

const renderCommissionsSection = (
  h: Html.H<AppMessage>,
  commissions: ReadonlyArray<CommissionRecord>,
  busy: boolean,
  confirmingCancelCommissionId: string | null
) => {
  const totalRevenueMicros = commissions.reduce(
    (acc, c) => acc + c.totalPriceMicros,
    0
  );
  const totalEstProfitMicros = commissions.reduce(
    (acc, c) =>
      acc + (c.totalPriceMicros - (c.builtCostMicros ?? c.estimatedCostMicros)),
    0
  );

  return h.section.class("space-y-3").children(
    h.div.class("flex flex-wrap items-center justify-between gap-2").children(
      h.div.children(
        h.h2
          .class("text-base font-semibold tracking-tight text-foreground")
          .children(`Encargos activos (${commissions.length})`),
        h.p
          .class("text-xs text-muted-foreground")
          .children(
            "Venta directa a pedido: modelos tuyos o piezas únicas a medida."
          )
      ),
      Button(h, {
        props: { disabled: busy },
        onPress: AppMessage.OpenedCommissionModal({}),
      })
        .class(`${ds.btn.primaryPill} min-h-9 px-3.5 text-xs`)
        .children("+ Nuevo encargo")
    ),

    commissions.length > 0
      ? h.div
          .class("grid grid-cols-2 gap-2.5")
          .children(
            h.div
              .class(`${ds.card.base} p-3`)
              .children(
                h.p
                  .class("text-[11px] text-muted-foreground")
                  .children("Total encargos"),
                h.p
                  .class("mt-0.5 text-base font-bold tabular-nums")
                  .children(formatMoneyMicros(totalRevenueMicros))
              ),
            h.div
              .class(`${ds.card.base} p-3`)
              .children(
                h.p
                  .class("text-[11px] text-muted-foreground")
                  .children("Ganancia estimada"),
                h.p
                  .class(
                    `mt-0.5 text-base font-bold tabular-nums ${
                      totalEstProfitMicros >= 0 ? "text-success" : "text-danger"
                    }`
                  )
                  .children(
                    `${totalEstProfitMicros >= 0 ? "+" : ""}${formatMoneyMicros(totalEstProfitMicros)}`
                  )
              )
          )
      : null,

    commissions.length === 0
      ? h.div.class(`${ds.card.empty} space-y-3 p-5 text-center`).children(
          h.p
            .class("text-sm font-medium text-foreground")
            .children("No tenés encargos pendientes."),
          h.p
            .class("text-xs text-muted-foreground")
            .children(
              "Cuando alguien te encargue una pieza, cargala acá para descontar los insumos al armarla y sumar la ganancia al entregarla."
            ),
          h.div.class("pt-1").children(
            Button(h, {
              props: { disabled: busy },
              onPress: AppMessage.OpenedCommissionModal({}),
            })
              .class(`${ds.btn.primaryPill} min-h-10 px-4 text-xs`)
              .children("+ Nuevo encargo")
          )
        )
      : h.div
          .class("space-y-2.5")
          .children(
            ...commissions.map((comm) =>
              renderCommissionCard(
                h,
                comm,
                busy,
                confirmingCancelCommissionId === comm.id
              )
            )
          )
  );
};

const voidSalePrompt = (sale: SaleRecord): string => {
  if (sale.stockSource === "commission") {
    return "¿Anulás esta venta? El encargo vuelve a Encargos (lista para entregar).";
  }
  const unitWord = sale.quantitySold === 1 ? "pieza" : "piezas";
  const verb = sale.quantitySold === 1 ? "Vuelve" : "Vuelven";
  if (sale.stockSource === "local") {
    return `¿Anulás esta venta? ${verb} ${sale.quantitySold} ${unitWord} al local.`;
  }
  return `¿Anulás esta venta? ${verb} ${sale.quantitySold} ${unitWord} al taller.`;
};

const renderSaleRow = (
  h: Html.H<AppMessage>,
  sale: SaleRecord,
  coverPhotoUrl: string | null,
  busy: boolean,
  isConfirmingVoid: boolean
) => {
  const isVoided = sale.status === "voided";
  const profitMicros = sale.totalRevenueMicros - sale.totalCostMicros;
  const channelLabel = sale.channel === "direct" ? "Directa" : "A local";
  const channelClass =
    sale.channel === "direct" ? ds.badge.low : ds.badge.neutral;

  let sourceBadge: string | null = null;
  if (sale.isCustom) {
    sourceBadge = "A medida";
  } else if (sale.stockSource === "commission") {
    sourceBadge = "Encargo";
  } else if (sale.stockSource === "local") {
    sourceBadge = "Consignación";
  }

  return h.li
    .key(sale.id)
    .class(
      `${ds.card.base} space-y-2.5 px-3.5 py-3 text-sm ${
        isVoided ? "opacity-60" : ""
      }`
    )
    .children(
      h.div.class("flex items-start justify-between gap-3").children(
        h.div
          .class("flex min-w-0 items-start gap-2.5")
          .children(
            coverPhotoUrl
              ? h.img
                  .attr("src", coverPhotoUrl)
                  .attr("alt", sale.designName)
                  .class(
                    "mt-0.5 h-10 w-10 shrink-0 rounded-lg border border-border object-cover"
                  )
              : null,
            h.div
              .class("min-w-0 space-y-1")
              .children(
                h.p
                  .class(
                    `truncate font-semibold ${isVoided ? "line-through text-muted-foreground" : "text-foreground"}`
                  )
                  .children(`${sale.designName} × ${sale.quantitySold}`),
                h.div
                  .class("flex flex-wrap items-center gap-1.5")
                  .children(
                    h.span.class(channelClass).children(channelLabel),
                    sourceBadge
                      ? h.span
                          .class(
                            "rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                          )
                          .children(sourceBadge)
                      : null,
                    isVoided
                      ? h.span
                          .class(
                            "rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground"
                          )
                          .children("Anulada")
                      : null,
                    sale.clientName
                      ? h.span
                          .class(
                            "truncate text-xs font-medium text-foreground/80"
                          )
                          .children(sale.clientName)
                      : null,
                    sale.notes
                      ? h.span
                          .class("truncate text-xs text-muted-foreground")
                          .children(sale.notes)
                      : null
                  )
              )
          ),
        h.div
          .class("flex shrink-0 flex-col items-end gap-1 text-right")
          .children(
            h.span
              .class(
                `text-sm font-semibold tabular-nums ${isVoided ? "line-through text-muted-foreground" : "text-foreground"}`
              )
              .children(formatMoneyMicros(sale.totalRevenueMicros)),
            isVoided
              ? null
              : h.span
                  .class(
                    `text-xs font-semibold tabular-nums ${
                      profitMicros >= 0 ? "text-success" : "text-danger"
                    }`
                  )
                  .children(
                    `${profitMicros >= 0 ? "+" : ""}${formatMoneyMicros(profitMicros)}`
                  ),
            isVoided
              ? null
              : Button(h, {
                  props: { disabled: busy },
                  onPress: AppMessage.RequestedConfirmVoidSale({
                    saleId: sale.id,
                  }),
                })
                  .class(
                    "min-h-7 rounded-lg px-2 py-0.5 text-[11px] font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40"
                  )
                  .children("Anular")
          )
      ),
      !isVoided && isConfirmingVoid
        ? h.div
            .class(
              "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs"
            )
            .children(
              h.p
                .class("font-medium text-danger")
                .children(voidSalePrompt(sale)),
              h.div.class("flex items-center gap-2").children(
                Button(h, {
                  props: { disabled: busy },
                  onPress: AppMessage.DismissedConfirmVoidSale(),
                })
                  .class(
                    "min-h-9 rounded-lg border border-border bg-surface px-3 font-semibold text-foreground hover:bg-muted"
                  )
                  .children("Mantener venta"),
                Button(h, {
                  props: { disabled: busy },
                  onPress: AppMessage.RequestedVoidSale({ saleId: sale.id }),
                })
                  .class(
                    "min-h-9 rounded-lg bg-danger px-3.5 font-semibold text-white hover:opacity-95"
                  )
                  .children("Sí, anular venta")
              )
            )
        : null
    );
};

const renderStockEmptyOrList = (
  h: Html.H<AppMessage>,
  designs: ReadonlyArray<DesignWithRecipe>,
  stockEntries: ReadonlyArray<DesignWithRecipe>,
  soldQtyByDesign: ReadonlyMap<string, number>,
  model: ViewModel
) => {
  if (designs.length === 0) {
    return h.div
      .class(`${ds.card.empty} space-y-3 p-5 text-center`)
      .children(
        h.p
          .class("text-sm font-medium text-foreground")
          .children("Todavía no cargaste ningún modelo."),
        h.p
          .class("text-xs text-muted-foreground")
          .children(
            "Creá tus modelos primero para llevar el stock terminado y registrar ventas."
          ),
        h.a
          .attr("href", AppRoute.Designs.href())
          .class(`${ds.btn.primaryPill} min-h-10 px-4 text-xs`)
          .children("Ir a Modelos")
      );
  }

  if (stockEntries.length === 0) {
    const hasSearch = model.stockSearch.trim().length > 0;
    return h.div.class(`${ds.card.empty} space-y-3 p-5 text-center`).children(
      h.p
        .class("text-sm font-medium text-foreground")
        .children(
          hasSearch
            ? "No encontramos modelos con esa búsqueda."
            : "Todavía no tenés piezas listas en taller."
        ),
      h.p.class("text-xs text-muted-foreground").children(
        (() => {
          if (!hasSearch) {
            return "Cuando armás desde Hacer se suman solas acá, o tocá «+ Ajustar stock» para cargar las que ya tenés hechas.";
          }
          if (model.stockShowZero) {
            return "Probá con otro nombre o limpiá la búsqueda.";
          }
          return "Probá con otro nombre o activá «Ver sin stock».";
        })()
      ),
      hasSearch
        ? h.div.class("flex flex-wrap justify-center gap-2 pt-1").children(
            Button(h, {
              props: { disabled: false },
              onPress: AppMessage.UpdatedStockSearch({ value: "" }),
            })
              .class(`${ds.btn.secondary} min-h-10 px-4 text-xs`)
              .children("Limpiar búsqueda"),
            model.stockShowZero
              ? null
              : Button(h, {
                  props: { disabled: false },
                  onPress: AppMessage.ToggledStockShowZero(),
                })
                  .class(`${ds.btn.soft} min-h-10 px-4 text-xs`)
                  .children("Ver sin stock")
          )
        : h.div.class("flex flex-wrap justify-center gap-2 pt-1").children(
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.OpenedFinishedStockAdjustModal({
                designId: designs[0]?.design.id ?? null,
              }),
            })
              .class(`${ds.btn.primaryPill} min-h-10 px-4 text-xs`)
              .children("+ Ajustar stock"),
            h.a
              .attr("href", AppRoute.Home.href())
              .class(`${ds.btn.secondary} min-h-10 px-4 text-xs`)
              .children("Ir a Hacer")
          )
    );
  }

  return h.div
    .class("space-y-2.5")
    .children(
      ...stockEntries.map((entry) =>
        renderDesignStockCard(
          h,
          entry,
          soldQtyByDesign.get(entry.design.id) ?? 0,
          model.busy
        )
      )
    );
};

const groupSalesByDate = (
  sales: ReadonlyArray<SaleRecord>,
  nowIso: string
): ReadonlyArray<{
  readonly dayKey: string;
  readonly label: string;
  readonly items: Array<SaleRecord>;
}> => {
  const groups: Array<{
    readonly dayKey: string;
    readonly label: string;
    readonly items: Array<SaleRecord>;
  }> = [];
  for (const sale of sales) {
    const dayKey = toArgentinaDayKey(sale.soldAt);
    const last = groups.at(-1);
    if (last && last.dayKey === dayKey) {
      last.items.push(sale);
    } else {
      groups.push({
        dayKey,
        label: formatSaleDateGroupLabel(sale.soldAt, nowIso),
        items: [sale],
      });
    }
  }
  return groups;
};

const renderExpensesListContent = (
  h: Html.H<AppMessage>,
  model: ViewModel,
  visible: ViewModel["workspace"]["expenses"],
  expensesHasMore: boolean
) => {
  if (model.expensesLoading && visible.length === 0) {
    return h.p
      .class("text-xs text-muted-foreground")
      .children("Cargando gastos...");
  }
  if (visible.length === 0) {
    if (model.expensesLoadError !== null) {
      return null;
    }
    return h.p
      .class("text-xs text-muted-foreground")
      .children("Sin gastos extras registrados en este período.");
  }
  return h.div.class("space-y-2.5").children(
    h.ul.class("divide-y divide-border").children(
      ...visible.map((exp) =>
        h.li
          .key(exp.id)
          .class("space-y-2 py-2 text-xs first:pt-0 last:pb-0")
          .children(
            h.div.class("flex items-center justify-between gap-3").children(
              h.div
                .class("min-w-0")
                .children(
                  h.p
                    .class("truncate font-semibold text-foreground")
                    .children(exp.title),
                  h.p
                    .class("truncate text-muted-foreground")
                    .children(
                      exp.notes
                        ? `${SHOP_EXPENSE_CATEGORY_LABELS[exp.category]} · ${exp.notes}`
                        : SHOP_EXPENSE_CATEGORY_LABELS[exp.category]
                    )
                ),
              h.div.class("flex shrink-0 items-center gap-2").children(
                h.span
                  .class("font-semibold text-foreground tabular-nums")
                  .children(`−${formatMoneyMicros(exp.amountMicros)}`),
                Button(h, {
                  props: { disabled: model.busy },
                  onPress: AppMessage.RequestedConfirmVoidExpense({
                    expenseId: exp.id,
                  }),
                })
                  .class(
                    "rounded-lg px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:bg-muted hover:text-danger"
                  )
                  .children("Eliminar")
              )
            ),
            model.confirmingVoidExpenseId === exp.id
              ? h.div
                  .class(
                    "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-xs"
                  )
                  .children(
                    h.p
                      .class("font-medium text-danger")
                      .children(`¿Eliminás el gasto «${exp.title}»?`),
                    h.div.class("flex items-center gap-2").children(
                      Button(h, {
                        props: { disabled: model.busy },
                        onPress: AppMessage.DismissedConfirmVoidExpense(),
                      })
                        .class(
                          "min-h-8 rounded-lg border border-border bg-surface px-2.5 font-semibold text-foreground hover:bg-muted"
                        )
                        .children("Mantener gasto"),
                      Button(h, {
                        props: { disabled: model.busy },
                        onPress: AppMessage.RequestedVoidExpense({
                          expenseId: exp.id,
                        }),
                      })
                        .class(
                          "min-h-8 rounded-lg bg-danger px-3 font-semibold text-white hover:opacity-95"
                        )
                        .children("Sí, eliminar gasto")
                    )
                  )
              : null
          )
      )
    ),
    expensesHasMore
      ? Button(h, {
          props: { disabled: model.expensesLoading },
          onPress: AppMessage.RequestedLoadMoreExpenses(),
        })
          .class(`${ds.btn.secondary} min-h-9 w-full text-xs`)
          .children(
            model.expensesLoading ? "Cargando gastos..." : "Cargar más gastos"
          )
      : null
  );
};

const renderExpensesCard = (
  h: Html.H<AppMessage>,
  model: ViewModel,
  allowedMonths: ReadonlySet<string> | null
) => {
  const { expenses, expensesHasMore } = model.workspace;
  const visible = expenses.filter((exp) =>
    allowedMonths
      ? allowedMonths.has(toArgentinaMonthKey(exp.incurredAt))
      : true
  );
  const countSuffix = expensesHasMore ? "+" : "";

  return h.div.class(`${ds.card.base} space-y-2.5 p-3.5 sm:p-4`).children(
    h.div.class("flex items-center justify-between gap-2").children(
      h.div.children(
        h.h3
          .class("text-sm font-semibold text-foreground")
          .children(
            model.expensesLoadError !== null && visible.length === 0
              ? "Gastos extras"
              : `Gastos extras (${visible.length}${countSuffix})`
          ),
        h.p
          .class("text-xs text-muted-foreground")
          .children("Bolsas, tarjetas, envíos o comisiones del período.")
      ),
      Button(h, {
        props: { disabled: model.busy },
        onPress: AppMessage.OpenedExpenseModal(),
      })
        .class(`${ds.btn.secondary} min-h-8 px-3 text-xs`)
        .children("+ Gasto")
    ),
    model.expensesLoadError
      ? h.div
          .class(
            "flex items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger-subtle px-3 py-2 text-xs text-danger"
          )
          .children(
            h.span.children(model.expensesLoadError),
            Button(h, {
              props: { disabled: model.expensesLoading },
              onPress: AppMessage.RequestedRetryExpenses(),
            })
              .class(`${ds.btn.secondary} min-h-7 px-2.5 text-[11px]`)
              .children("Reintentar")
          )
      : null,
    renderExpensesListContent(h, model, visible, expensesHasMore)
  );
};

const renderSalesHistorySection = (
  h: Html.H<AppMessage>,
  model: ViewModel,
  visibleSales: ReadonlyArray<SaleRecord>,
  filteredSoldUnits: number,
  coverByDesignId: ReadonlyMap<string, string | null>,
  allowedMonths: ReadonlySet<string> | null
) => {
  const groupedSales = groupSalesByDate(
    visibleSales,
    model.workspace.serverNowIso
  );
  const channelFilters: ReadonlyArray<{
    readonly key: SalesChannelFilter;
    readonly label: string;
  }> = [
    { key: "all", label: "Todas" },
    { key: "direct", label: "Directa" },
    { key: "wholesale", label: "A local" },
  ];

  return h.section.class("space-y-4").children(
    h.div.class("space-y-3").children(
      h.div.class("flex flex-wrap items-center justify-between gap-2").children(
        h.h2
          .class("text-base font-semibold tracking-tight text-foreground")
          .children(`Últimas ventas (${filteredSoldUnits})`),
        h.div.class("flex items-center gap-1.5").children(
          ...channelFilters.map(({ key, label }) => {
            const active = model.salesChannelFilter === key;
            return Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.SelectedSalesChannelFilter({
                channel: key,
              }),
            })
              .key(`sale-channel-${key}`)
              .class(
                `min-h-8 rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? "bg-foreground text-surface"
                    : "border border-border bg-surface text-muted-foreground hover:bg-muted"
                }`
              )
              .children(label);
          })
        )
      ),
      model.salesLoadError !== null && !model.salesLoading
        ? h.div
            .class(
              "space-y-3 rounded-2xl border border-danger/35 bg-danger/10 p-4 text-center"
            )
            .children(
              h.p
                .class("text-sm font-semibold text-danger")
                .children(model.salesLoadError),
              Button(h, {
                props: { disabled: model.busy || model.salesLoading },
                onPress: AppMessage.RequestedRetrySales(),
              })
                .class(
                  "inline-flex min-h-10 items-center justify-center rounded-xl border border-danger/40 bg-surface px-4 text-xs font-semibold text-danger hover:bg-danger/5"
                )
                .children("Reintentar")
            )
        : null,
      groupedSales.length === 0 &&
        model.salesLoadError === null &&
        !(
          !model.salesLoading &&
          hasStaleRefresh(model) &&
          model.salesPageOverride === null &&
          (model.salesChannelFilter !== "all" || model.salesMonthFilter !== "")
        )
        ? h.div
            .class(`${ds.card.empty} space-y-2 p-5 text-center`)
            .children(
              h.p
                .class("text-sm font-medium text-foreground")
                .children(
                  model.salesLoading
                    ? "Cargando ventas..."
                    : "Todavía no registraste ventas en este período."
                ),
              model.salesLoading
                ? null
                : h.p
                    .class("text-xs text-muted-foreground")
                    .children(
                      "Cuando vendas desde Stock, desde el local o entregues un encargo, va a sumar acá."
                    )
            )
        : null,
      groupedSales.length > 0
        ? h.div.class("space-y-4").children(
            ...groupedSales.map((group) =>
              h.div
                .key(`sales-group-${group.dayKey}`)
                .class("space-y-2")
                .children(
                  h.h3
                    .class(
                      "text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                    )
                    .children(group.label),
                  h.ul
                    .class("space-y-2")
                    .children(
                      ...group.items.map((sale) =>
                        renderSaleRow(
                          h,
                          sale,
                          coverByDesignId.get(sale.designId) ?? null,
                          model.busy,
                          model.confirmingVoidSaleId === sale.id
                        )
                      )
                    )
                )
            ),
            model.workspace.salesHasMore && model.salesLoadError === null
              ? Button(h, {
                  props: { disabled: model.busy || model.salesLoading },
                  onPress: AppMessage.RequestedLoadMoreSales(),
                })
                  .class(`${ds.btn.secondary} min-h-10 w-full text-xs`)
                  .children(
                    model.salesLoading
                      ? "Cargando ventas..."
                      : "Cargar más ventas"
                  )
              : null
          )
        : null
    ),
    renderExpensesCard(h, model, allowedMonths)
  );
};

const resolveSelectedPeriod = (
  salesMonthFilter: string,
  currentMonthKey: string,
  availableMonths: ReadonlyArray<string>
): string => {
  if (
    salesMonthFilter === LAST_3_MONTHS_FILTER ||
    salesMonthFilter === currentMonthKey ||
    (salesMonthFilter && availableMonths.includes(salesMonthFilter))
  ) {
    return salesMonthFilter;
  }
  return "";
};

const filterAndSortStockDesigns = (
  designs: ReadonlyArray<DesignWithRecipe>,
  stockSearch: string,
  stockShowZero: boolean
) => {
  const localEntries = designs
    .filter((entry) => entry.design.localStockQty > 0)
    .toSorted((a, b) => {
      if (b.design.localStockQty !== a.design.localStockQty) {
        return b.design.localStockQty - a.design.localStockQty;
      }
      return a.design.name.localeCompare(b.design.name, "es-AR", {
        sensitivity: "base",
      });
    });

  const searchNorm = normalizeSearchText(stockSearch);
  const stockEntries = designs
    .filter((entry) => {
      if (!stockShowZero && entry.design.finishedStockQty <= 0) {
        return false;
      }
      if (!searchNorm) return true;
      const hay = normalizeSearchText(
        `${entry.design.name} ${entry.design.sku} ${formatDesignCategoryLabel(entry.design.category)} ${entry.design.notes}`
      );
      return hay.includes(searchNorm);
    })
    .toSorted((a, b) => {
      if (b.design.finishedStockQty !== a.design.finishedStockQty) {
        return b.design.finishedStockQty - a.design.finishedStockQty;
      }
      return a.design.name.localeCompare(b.design.name, "es-AR", {
        sensitivity: "base",
      });
    });

  return { localEntries, stockEntries };
};

const periodPillClass = (active: boolean): string =>
  `min-h-8 rounded-full px-3 py-1 text-xs font-semibold transition ${
    active
      ? "bg-foreground text-surface"
      : "border border-border bg-surface text-muted-foreground hover:bg-muted"
  }`;

const renderPeriodFilterBar = (
  h: Html.H<AppMessage>,
  selectedPeriod: string,
  currentMonthKey: string,
  olderMonths: ReadonlyArray<string>,
  busy: boolean
) =>
  h.div.class("flex flex-wrap items-center gap-1.5").children(
    Button(h, {
      props: { disabled: busy },
      onPress: AppMessage.SelectedSalesMonthFilter({ monthKey: "" }),
    })
      .class(periodPillClass(selectedPeriod === ""))
      .children("Todo"),
    Button(h, {
      props: { disabled: busy },
      onPress: AppMessage.SelectedSalesMonthFilter({
        monthKey: currentMonthKey,
      }),
    })
      .class(periodPillClass(selectedPeriod === currentMonthKey))
      .children("Este mes"),
    Button(h, {
      props: { disabled: busy },
      onPress: AppMessage.SelectedSalesMonthFilter({
        monthKey: LAST_3_MONTHS_FILTER,
      }),
    })
      .class(periodPillClass(selectedPeriod === LAST_3_MONTHS_FILTER))
      .children("3 meses"),
    olderMonths.length > 0
      ? h.select
          .attr("aria-label", "Elegir otro mes")
          .prop(
            "value",
            olderMonths.includes(selectedPeriod) ? selectedPeriod : ""
          )
          .on("change", ({ value }) =>
            AppMessage.SelectedSalesMonthFilter({ monthKey: value })
          )
          .class(
            `${ds.input.compact} min-h-8 rounded-full bg-surface px-3 text-xs font-semibold`
          )
          .children(
            h.option.attr("value", "").children("Otro mes..."),
            ...olderMonths.map((mk) =>
              h.option
                .key(`month-opt-${mk}`)
                .attr("value", mk)
                .children(formatMonthKeyLabel(mk))
            )
          )
      : null
  );

const renderStudioStockSection = (
  h: Html.H<AppMessage>,
  designs: ReadonlyArray<DesignWithRecipe>,
  localEntries: ReadonlyArray<DesignWithRecipe>,
  stockEntries: ReadonlyArray<DesignWithRecipe>,
  soldQtyByDesign: ReadonlyMap<string, number>,
  summary: ReturnType<typeof computeSalesOverviewFromRollups>,
  model: ViewModel
) =>
  h.section.class("space-y-5").children(
    renderLocalConsignmentSection(h, localEntries, summary, model.busy),
    h.section.class("space-y-3").children(
      h.div.class("flex flex-wrap items-center justify-between gap-2").children(
        h.div.children(
          h.h2
            .class("text-base font-semibold tracking-tight text-foreground")
            .children(`En taller (${summary.inStockUnits})`),
          h.p
            .class("text-xs text-muted-foreground tabular-nums")
            .children(
              summary.inStockUnits > 0
                ? `${formatMoneyMicros(summary.inStockValueMicros)} listas para vender o llevar al local`
                : "Piezas terminadas listas en tu taller."
            )
        ),
        Button(h, {
          props: { disabled: model.busy || designs.length === 0 },
          onPress: AppMessage.OpenedFinishedStockAdjustModal({
            designId: designs[0]?.design.id ?? null,
          }),
        })
          .class(`${ds.btn.secondary} min-h-9 px-3 text-xs`)
          .children("+ Ajustar stock")
      ),
      h.div.class("flex flex-wrap items-center gap-2").children(
        h.div.class("min-w-44 flex-1").children(
          renderSearchField(h, {
            value: model.stockSearch,
            placeholder: "Buscar modelo en taller...",
            ariaLabel: "Buscar modelo en taller",
            onUpdate: (value) => AppMessage.UpdatedStockSearch({ value }),
          })
        ),
        h.label
          .class(
            "inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-muted-foreground select-none hover:text-foreground"
          )
          .children(
            h.input
              .attr("type", "checkbox")
              .prop("checked", model.stockShowZero)
              .on("change", () => AppMessage.ToggledStockShowZero())
              .class("h-4 w-4 accent-primary"),
            "Ver sin stock"
          )
      ),
      renderStockEmptyOrList(h, designs, stockEntries, soldQtyByDesign, model)
    )
  );

export function renderStockView(h: Html.H<AppMessage>, model: ViewModel) {
  const {
    designs,
    sales,
    salesMonthlyRollups,
    salesDesignTotals,
    salesDailyProfitSeries,
    expensesMonthlyRollups,
    expensesDailySeries,
    materialPurchasesMonthlyRollups,
    commissions,
    serverNowIso,
  } = model.workspace;

  const currentMonthKey = toArgentinaMonthKey(serverNowIso);
  const availableMonths = listAvailableSaleMonthsFromRollups(
    salesMonthlyRollups,
    expensesMonthlyRollups,
    materialPurchasesMonthlyRollups
  );
  const selectedPeriod = resolveSelectedPeriod(
    model.salesMonthFilter,
    currentMonthKey,
    availableMonths
  );
  const allowedMonths = resolveAllowedMonthSet(
    selectedPeriod || null,
    serverNowIso
  );
  const singleMonthKey =
    selectedPeriod && selectedPeriod !== LAST_3_MONTHS_FILTER
      ? selectedPeriod
      : null;

  const summary = computeSalesOverviewFromRollups(
    designs,
    salesMonthlyRollups,
    singleMonthKey,
    {
      allowedMonths,
      expensesMonthlyRollups,
      materialPurchasesMonthlyRollups,
    }
  );
  const curve = computeCumulativeProfitCurve(
    salesDailyProfitSeries,
    allowedMonths,
    expensesDailySeries,
    {
      expectedTotalNetMicros: summary.netProfitMicros,
      fallbackPeriodKey: singleMonthKey,
      hasActivity: summary.soldUnits > 0 || summary.extraExpensesMicros > 0,
    }
  );
  const filteredSoldUnits = computeFilteredSoldUnitsFromRollups(
    salesMonthlyRollups,
    model.salesChannelFilter,
    singleMonthKey,
    allowedMonths
  );

  const soldByDesign = toDesignSalesMap(salesDesignTotals);
  const soldQtyByDesign = new Map<string, number>();
  const coverByDesignId = new Map<string, string | null>();
  for (const entry of designs) {
    soldQtyByDesign.set(
      entry.design.id,
      soldByDesign.get(entry.design.id)?.soldQty ?? 0
    );
    coverByDesignId.set(entry.design.id, entry.photos[0]?.url ?? null);
  }

  const { localEntries, stockEntries } = filterAndSortStockDesigns(
    designs,
    model.stockSearch,
    model.stockShowZero
  );

  const isFilteredSalesView =
    model.salesChannelFilter !== "all" || selectedPeriod.length > 0;
  const hideSalesRows =
    model.salesLoadError !== null ||
    (hasStaleRefresh(model) &&
      model.salesPageOverride === null &&
      isFilteredSalesView);
  const visibleSales = hideSalesRows ? [] : sales;

  const olderMonths = availableMonths.filter((m) => m !== currentMonthKey);
  const periodLabel = formatPeriodBadge(selectedPeriod, currentMonthKey);
  const totalStockUnits = summary.inStockUnits + summary.localStockUnits;

  let activeTabPanel = renderSalesHistorySection(
    h,
    model,
    visibleSales,
    filteredSoldUnits,
    coverByDesignId,
    allowedMonths
  );
  if (model.stockTabMode === "in_stock") {
    activeTabPanel = renderStudioStockSection(
      h,
      designs,
      localEntries,
      stockEntries,
      soldQtyByDesign,
      summary,
      model
    );
  } else if (model.stockTabMode === "commissions") {
    activeTabPanel = renderCommissionsSection(
      h,
      commissions,
      model.busy,
      model.confirmingCancelCommissionId
    );
  }

  return h.div.class("space-y-5").children(
    h.div.class("flex flex-wrap items-center justify-between gap-3").children(
      h.div.children(
        h.h1
          .class("text-xl font-bold tracking-tight sm:text-2xl")
          .children("Stock y ventas"),
        h.p
          .class("text-xs text-muted-foreground sm:text-sm")
          .children("Tu ganancia neta, piezas en el local y encargos directos.")
      ),
      h.div.class("flex flex-wrap items-center gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.OpenedExpenseModal(),
        })
          .class(`${ds.btn.secondary} min-h-9 px-3 text-xs`)
          .children("+ Gasto"),
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.OpenedCommissionModal({}),
        })
          .class(`${ds.btn.primaryPill} min-h-9 px-3.5 text-xs`)
          .children("+ Encargo")
      )
    ),

    renderPeriodFilterBar(
      h,
      selectedPeriod,
      currentMonthKey,
      olderMonths,
      model.busy
    ),

    renderHeroNetProfitCard(h, summary, curve, periodLabel),

    h.div
      .attr("role", "tablist")
      .attr("aria-label", "Sección de stock y ventas")
      .class(`${ds.segmented.track} grid-cols-3`)
      .children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.SelectedStockTabMode({ mode: "in_stock" }),
        })
          .attr("role", "tab")
          .attr(
            "aria-selected",
            model.stockTabMode === "in_stock" ? "true" : "false"
          )
          .class(ds.segmented.item(model.stockTabMode === "in_stock"))
          .children(`Stock (${totalStockUnits})`),
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.SelectedStockTabMode({ mode: "commissions" }),
        })
          .attr("role", "tab")
          .attr(
            "aria-selected",
            model.stockTabMode === "commissions" ? "true" : "false"
          )
          .class(ds.segmented.item(model.stockTabMode === "commissions"))
          .children(`Encargos (${commissions.length})`),
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.SelectedStockTabMode({ mode: "sold" }),
        })
          .attr("role", "tab")
          .attr(
            "aria-selected",
            model.stockTabMode === "sold" ? "true" : "false"
          )
          .class(ds.segmented.item(model.stockTabMode === "sold"))
          .children(`Vendidas (${summary.soldUnits})`)
      ),

    activeTabPanel
  );
}

const getSellQtyError = (
  isQtyInvalid: boolean,
  isQtyOverStock: boolean,
  availableQty: number,
  isLocal: boolean
): string | null => {
  if (isQtyInvalid) return "Ingresá un número entero mayor a 0.";
  if (isQtyOverStock) {
    return isLocal
      ? `Solo tenés ${availableQty} en el local.`
      : `Solo tenés ${availableQty} en taller.`;
  }
  return null;
};

const renderSellChannelSelector = (
  h: Html.H<AppMessage>,
  entry: DesignWithRecipe,
  selectedChannel: "direct" | "wholesale",
  busy: boolean
) =>
  h.div.class("space-y-1.5").children(
    h.span
      .class("block text-xs font-medium text-muted-foreground")
      .children("Tipo de venta"),
    h.div.class("grid grid-cols-2 gap-2.5").children(
      Button(h, {
        props: { disabled: busy },
        onPress: AppMessage.SelectedSellChannel({ channel: "direct" }),
      })
        .class(
          `flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition ${
            selectedChannel === "direct"
              ? "border-primary bg-accent text-foreground"
              : "border-border bg-surface text-muted-foreground hover:bg-muted/60"
          }`
        )
        .children(
          h.span.class("text-xs font-medium").children("Venta directa"),
          h.span
            .class("mt-0.5 text-sm font-bold tabular-nums")
            .children(
              entry.design.retailPriceMicros === null
                ? "Sin precio"
                : `${formatMoneyMicros(entry.design.retailPriceMicros)} c/u`
            )
        ),
      Button(h, {
        props: { disabled: busy },
        onPress: AppMessage.SelectedSellChannel({ channel: "wholesale" }),
      })
        .class(
          `flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition ${
            selectedChannel === "wholesale"
              ? "border-primary bg-accent text-foreground"
              : "border-border bg-surface text-muted-foreground hover:bg-muted/60"
          }`
        )
        .children(
          h.span.class("text-xs font-medium").children("Venta a local"),
          h.span
            .class("mt-0.5 text-sm font-bold tabular-nums")
            .children(
              entry.design.wholesalePriceMicros === null
                ? "Sin precio"
                : `${formatMoneyMicros(entry.design.wholesalePriceMicros)} c/u`
            )
        )
    )
  );

const renderSellProfitBox = (
  h: Html.H<AppMessage>,
  totalRevenueMicros: number,
  totalCostMicros: number,
  profitMicros: number
) =>
  h.div
    .class(
      "space-y-1 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs tabular-nums"
    )
    .children(
      h.div
        .class("flex items-center justify-between")
        .children(
          h.span.class("text-muted-foreground").children("Total venta"),
          h.span
            .class("font-semibold text-foreground")
            .children(formatMoneyMicros(totalRevenueMicros))
        ),
      h.div
        .class("flex items-center justify-between")
        .children(
          h.span.class("text-muted-foreground").children("Costo materiales"),
          h.span
            .class("text-muted-foreground")
            .children(`−${formatMoneyMicros(totalCostMicros)}`)
        ),
      h.div
        .class(
          "flex items-center justify-between border-t border-border pt-1.5"
        )
        .children(
          h.span
            .class("font-semibold text-foreground")
            .children("Ganancia neta"),
          h.span
            .class(
              `text-sm font-bold ${
                profitMicros >= 0 ? "text-success" : "text-danger"
              }`
            )
            .children(
              `${profitMicros >= 0 ? "+" : ""}${formatMoneyMicros(profitMicros)}`
            )
        )
    );

const renderSellModalHeader = (
  h: Html.H<AppMessage>,
  entry: DesignWithRecipe,
  availableQty: number,
  isLocal: boolean,
  busy: boolean
) => {
  const [coverPhoto] = entry.photos;
  const qtyWord = availableQty === 1 ? "disponible" : "disponibles";
  const whereLabel = isLocal ? "en el local" : "en taller";
  return h.div.class("flex items-start justify-between gap-3").children(
    h.div
      .class("flex min-w-0 items-center gap-3")
      .children(
        coverPhoto
          ? h.img
              .attr("src", coverPhoto.url)
              .attr("alt", entry.design.name)
              .class(
                "h-11 w-11 shrink-0 rounded-xl border border-border object-cover"
              )
          : null,
        h.div
          .class("min-w-0")
          .children(
            h.h2
              .class("truncate text-base font-semibold text-foreground")
              .children(
                isLocal
                  ? `Se vendió en el local: ${entry.design.name}`
                  : `Vender ${entry.design.name}`
              ),
            h.p
              .class("text-xs text-muted-foreground tabular-nums")
              .children(`${availableQty} ${qtyWord} ${whereLabel}`)
          )
      ),
    Button(h, {
      props: { disabled: busy },
      onPress: AppMessage.ClosedSellModal(),
    })
      .attr("aria-label", "Cerrar")
      .class(
        "min-h-9 min-w-9 rounded-full bg-muted text-sm font-semibold text-muted-foreground hover:text-foreground"
      )
      .children("×")
  );
};

const renderSellQtyStepper = (
  h: Html.H<AppMessage>,
  quantityValue: string,
  enteredQty: number,
  availableQty: number,
  maxQty: number,
  isQtyInvalid: boolean,
  qtyErrorMessage: string | null,
  busy: boolean
) =>
  h.div.class("space-y-1.5").children(
    h.div.class("flex items-center justify-between gap-3").children(
      h.span
        .class("text-sm font-medium text-foreground")
        .children(renderRequiredLabel(h, "Cantidad")),
      h.div
        .class(
          "flex items-center rounded-xl border border-border bg-background"
        )
        .children(
          Button(h, {
            props: { disabled: busy || enteredQty <= 1 },
            onPress: AppMessage.SteppedSellQty({ delta: -1 }),
          })
            .attr("aria-label", "Restar cantidad")
            .class(
              "min-h-10 min-w-10 text-base font-bold hover:bg-muted disabled:opacity-40"
            )
            .children("−"),
          Input(h, {
            props: { value: quantityValue, disabled: busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedSellField({
                field: "quantity",
                value,
              }),
          })
            .attr("type", "number")
            .attr("min", "1")
            .attr("max", String(maxQty))
            .attr("step", "1")
            .attr("aria-label", "Cantidad a vender")
            .attr("aria-required", "true")
            .class(
              "min-h-10 w-14 bg-transparent text-center text-base font-semibold tabular-nums"
            ),
          Button(h, {
            props: {
              disabled: busy || (!isQtyInvalid && enteredQty >= availableQty),
            },
            onPress: AppMessage.SteppedSellQty({ delta: 1 }),
          })
            .attr("aria-label", "Sumar cantidad")
            .class(
              "min-h-10 min-w-10 text-base font-bold hover:bg-muted disabled:opacity-40"
            )
            .children("+")
        )
    ),
    qtyErrorMessage
      ? h.p
          .class("text-right text-xs font-semibold text-danger")
          .children(qtyErrorMessage)
      : null
  );

const shouldShowMissingSellPriceHint = (params: {
  readonly canConfirm: boolean;
  readonly busy: boolean;
  readonly stale: boolean;
  readonly availableQty: number;
  readonly isQtyInvalid: boolean;
  readonly isQtyOverStock: boolean;
  readonly hasUnitPrice: boolean;
}): boolean =>
  !params.canConfirm &&
  !params.busy &&
  !params.stale &&
  params.availableQty > 0 &&
  !params.isQtyInvalid &&
  !params.isQtyOverStock &&
  !params.hasUnitPrice;

const renderSellMissingPriceHint = (h: Html.H<AppMessage>, show: boolean) =>
  show
    ? h.p
        .class("text-xs text-muted-foreground")
        .children("Ingresá el precio unitario para confirmar la venta.")
    : null;

export function renderSellModal(h: Html.H<AppMessage>, model: ViewModel) {
  const form = model.sellForm;
  if (!form.open || !form.designId) return null;

  const entry = model.workspace.designs.find(
    (d) => d.design.id === form.designId
  );
  if (!entry) return null;

  const isLocal = form.stockSource === "local";
  const availableQty = isLocal
    ? entry.design.localStockQty
    : entry.design.finishedStockQty;
  const maxQty = Math.max(1, availableQty);
  const qtyOpt = parseStrictPositiveInt(form.quantity);
  const enteredQty = Option.getOrElse(qtyOpt, () => 0);
  const isQtyInvalid = Option.isNone(qtyOpt);
  const isQtyOverStock = !isQtyInvalid && enteredQty > availableQty;
  const qtyErrorMessage = getSellQtyError(
    isQtyInvalid,
    isQtyOverStock,
    availableQty,
    isLocal
  );

  const unitPriceOpt = toCostMicrosChecked(form.unitPrice);
  const unitPriceMicros = Option.getOrElse(unitPriceOpt, () => 0);
  const totalRevenueMicros = unitPriceMicros * enteredQty;
  const totalCostMicros = entry.unitCostMicros * enteredQty;
  const profitMicros = totalRevenueMicros - totalCostMicros;
  const sellUnitPriceLabel = isLocal
    ? "Monto que cobrás c/u ($)"
    : "Precio unitario ($)";
  const canConfirm =
    !model.busy &&
    !hasStaleRefresh(model) &&
    availableQty > 0 &&
    !isQtyInvalid &&
    !isQtyOverStock &&
    Option.isSome(unitPriceOpt);

  return h.div
    .attr("role", "dialog")
    .attr("aria-modal", "true")
    .attr(
      "aria-label",
      isLocal
        ? `Registrar venta en el local: ${entry.design.name}`
        : `Vender ${entry.design.name}`
    )
    .class(
      "fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
    )
    .children(
      h.div
        .class(
          "max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-3xl border border-border bg-surface p-5 shadow-xl sm:rounded-2xl"
        )
        .children(
          renderSellModalHeader(h, entry, availableQty, isLocal, model.busy),

          renderSellQtyStepper(
            h,
            form.quantity,
            enteredQty,
            availableQty,
            maxQty,
            isQtyInvalid,
            qtyErrorMessage,
            model.busy
          ),

          isLocal
            ? h.div
                .class(
                  "rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs text-muted-foreground"
                )
                .children(
                  "Canal: Venta a local (se descuenta de tus piezas en consignación)."
                )
            : renderSellChannelSelector(h, entry, form.channel, model.busy),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span
              .class("text-muted-foreground")
              .children(renderRequiredLabel(h, sellUnitPriceLabel)),
            Input(h, {
              props: { value: form.unitPrice, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedSellField({ field: "unitPrice", value }),
            })
              .attr("aria-label", sellUnitPriceLabel)
              .attr("aria-required", "true")
              .attr("type", "number")
              .attr("step", "any")
              .attr("min", "0")
              .attr("placeholder", "Ej: 24000")
              .class(
                `${ds.input.base} min-h-10 w-full px-3 text-base font-semibold tabular-nums`
              )
          ),

          !isLocal && form.channel === "direct"
            ? h.label.class("block space-y-1 text-xs font-medium").children(
                h.span
                  .class("text-muted-foreground")
                  .children("Clienta (opcional)"),
                Input(h, {
                  props: { value: form.clientName, disabled: model.busy },
                  onUpdate: ({ value }) =>
                    AppMessage.UpdatedSellField({ field: "clientName", value }),
                })
                  .attr("maxlength", String(MAX_NAME_LEN))
                  .attr("placeholder", "Ej: Martina G.")
                  .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
              )
            : null,

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span.class("text-muted-foreground").children("Nota (opcional)"),
            Input(h, {
              props: { value: form.notes, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedSellField({ field: "notes", value }),
            })
              .attr("maxlength", String(MAX_NOTES_LEN))
              .attr("placeholder", "Ej: Feria Palermo, liquidación local...")
              .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
          ),

          renderSellProfitBox(
            h,
            totalRevenueMicros,
            totalCostMicros,
            profitMicros
          ),

          renderSellMissingPriceHint(
            h,
            shouldShowMissingSellPriceHint({
              canConfirm,
              busy: model.busy,
              stale: hasStaleRefresh(model),
              availableQty,
              isQtyInvalid,
              isQtyOverStock,
              hasUnitPrice: Option.isSome(unitPriceOpt),
            })
          ),

          renderModalErrorBanner(h, model),

          h.div.class("flex items-center gap-2 pt-1").children(
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ClosedSellModal(),
            })
              .class(`${ds.btn.secondary} min-h-11 flex-1 text-sm`)
              .children("Cancelar"),
            Button(h, {
              props: { disabled: !canConfirm },
              onPress: AppMessage.SubmittedSale(),
            })
              .class(
                `${ds.btn.primaryBlock} min-h-11 flex-1 text-sm disabled:opacity-40`
              )
              .children(model.busy ? "Guardando..." : "Confirmar venta")
          )
        )
    );
}

const renderAdjustQtyHint = (
  h: Html.H<AppMessage>,
  isAmountInvalid: boolean,
  isRemoveOverStock: boolean,
  currentQty: number,
  projectedQty: number
) => {
  if (isAmountInvalid) {
    return h.p
      .class("text-right text-xs font-semibold text-danger")
      .children("Ingresá un número entero mayor a 0.");
  }
  if (isRemoveOverStock) {
    return h.p
      .class("text-right text-xs font-semibold text-danger")
      .children(`Solo tenés ${currentQty} en taller.`);
  }
  return h.p
    .class("text-right text-xs text-muted-foreground tabular-nums")
    .children(`Quedarían ${projectedQty} en taller.`);
};

export function renderFinishedStockAdjustModal(
  h: Html.H<AppMessage>,
  model: ViewModel
) {
  const form = model.finishedStockAdjustForm;
  if (!form.open) return null;

  const { designs } = model.workspace;
  if (designs.length === 0) return null;

  const selectedDesign =
    designs.find((d) => d.design.id === form.designId) ?? designs[0] ?? null;
  const currentQty = selectedDesign
    ? selectedDesign.design.finishedStockQty
    : 0;
  const amountOpt = parseStrictPositiveInt(form.amount);
  const enteredAmount = Option.getOrElse(amountOpt, () => 0);
  const isAmountInvalid = Option.isNone(amountOpt);
  const isRemoveOverStock =
    !isAmountInvalid &&
    form.direction === "remove" &&
    enteredAmount > currentQty;
  let projectedQty = currentQty;
  if (!isAmountInvalid) {
    projectedQty =
      form.direction === "add"
        ? currentQty + enteredAmount
        : Math.max(0, currentQty - enteredAmount);
  }
  const canSave =
    !model.busy &&
    !hasStaleRefresh(model) &&
    !isAmountInvalid &&
    !isRemoveOverStock;

  return h.div
    .attr("role", "dialog")
    .attr("aria-modal", "true")
    .attr("aria-label", "Ajustar stock terminado")
    .class(
      "fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
    )
    .children(
      h.div
        .class(
          "max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-3xl border border-border bg-surface p-5 shadow-xl sm:rounded-2xl"
        )
        .children(
          h.div.class("flex items-start justify-between gap-3").children(
            h.div.children(
              h.h2
                .class("text-base font-semibold text-foreground")
                .children("Ajustar stock en taller"),
              h.p
                .class("text-xs text-muted-foreground")
                .children(
                  "Sumá piezas que ya tenías hechas o corregí el conteo sin tocar tus insumos."
                )
            ),
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ClosedFinishedStockAdjustModal(),
            })
              .attr("aria-label", "Cerrar")
              .class(
                "min-h-9 min-w-9 rounded-full bg-muted text-sm font-semibold text-muted-foreground hover:text-foreground"
              )
              .children("×")
          ),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span.class("text-muted-foreground").children("Modelo"),
            h.select
              .attr("aria-label", "Modelo a ajustar")
              .prop("value", selectedDesign?.design.id ?? "")
              .on("change", ({ value }) =>
                AppMessage.UpdatedFinishedStockAdjustField({
                  field: "designId",
                  value,
                })
              )
              .class(
                `${ds.input.base} min-h-10 w-full px-3 text-sm font-medium`
              )
              .children(
                ...designs.map((d) =>
                  h.option
                    .key(d.design.id)
                    .attr("value", d.design.id)
                    .children(
                      `${d.design.name} (${d.design.finishedStockQty} en taller)`
                    )
                )
              )
          ),

          h.div.class("grid grid-cols-2 gap-2").children(
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.UpdatedFinishedStockAdjustField({
                field: "direction",
                value: "add",
              }),
            })
              .class(
                `min-h-10 rounded-xl border text-xs font-semibold transition ${
                  form.direction === "add"
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border bg-surface text-muted-foreground hover:bg-muted"
                }`
              )
              .children("Sumar al stock"),
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.UpdatedFinishedStockAdjustField({
                field: "direction",
                value: "remove",
              }),
            })
              .class(
                `min-h-10 rounded-xl border text-xs font-semibold transition ${
                  form.direction === "remove"
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border bg-surface text-muted-foreground hover:bg-muted"
                }`
              )
              .children("Restar del stock")
          ),

          h.div.class("space-y-1.5").children(
            h.div.class("flex items-center justify-between gap-3").children(
              h.span
                .class("text-sm font-medium text-foreground")
                .children(renderRequiredLabel(h, "Cantidad")),
              h.div
                .class(
                  "flex items-center rounded-xl border border-border bg-background"
                )
                .children(
                  Button(h, {
                    props: { disabled: model.busy || enteredAmount <= 1 },
                    onPress: AppMessage.SteppedFinishedStockAdjustAmount({
                      delta: -1,
                    }),
                  })
                    .attr("aria-label", "Restar")
                    .class(
                      "min-h-10 min-w-10 text-base font-bold hover:bg-muted disabled:opacity-40"
                    )
                    .children("−"),
                  Input(h, {
                    props: { value: form.amount, disabled: model.busy },
                    onUpdate: ({ value }) =>
                      AppMessage.UpdatedFinishedStockAdjustField({
                        field: "amount",
                        value,
                      }),
                  })
                    .attr("type", "number")
                    .attr("min", "1")
                    .attr("step", "1")
                    .attr("aria-label", "Cantidad del ajuste")
                    .attr("aria-required", "true")
                    .class(
                      "min-h-10 w-14 bg-transparent text-center text-base font-semibold tabular-nums"
                    ),
                  Button(h, {
                    props: { disabled: model.busy },
                    onPress: AppMessage.SteppedFinishedStockAdjustAmount({
                      delta: 1,
                    }),
                  })
                    .attr("aria-label", "Sumar")
                    .class(
                      "min-h-10 min-w-10 text-base font-bold hover:bg-muted disabled:opacity-40"
                    )
                    .children("+")
                )
            ),
            renderAdjustQtyHint(
              h,
              isAmountInvalid,
              isRemoveOverStock,
              currentQty,
              projectedQty
            )
          ),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span.class("text-muted-foreground").children("Nota (opcional)"),
            Input(h, {
              props: { value: form.notes, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedFinishedStockAdjustField({
                  field: "notes",
                  value,
                }),
            })
              .attr("maxlength", String(MAX_NOTES_LEN))
              .attr("placeholder", "Ej: Stock inicial, regalo, conteo...")
              .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
          ),

          renderModalErrorBanner(h, model),

          h.div.class("flex items-center gap-2 pt-1").children(
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ClosedFinishedStockAdjustModal(),
            })
              .class(`${ds.btn.secondary} min-h-11 flex-1 text-sm`)
              .children("Cancelar"),
            Button(h, {
              props: { disabled: !canSave },
              onPress: AppMessage.SubmittedFinishedStockAdjust(),
            })
              .class(
                `${ds.btn.primaryBlock} min-h-11 flex-1 text-sm disabled:opacity-40`
              )
              .children(model.busy ? "Guardando..." : "Guardar ajuste")
          )
        )
    );
}
