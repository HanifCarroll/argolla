import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";
import { Option } from "effect";

import {
  computeFilteredSoldUnitsFromRollups,
  computeSalesOverviewFromRollups,
  filterSales,
  formatArgentinePercent,
  formatSaleDateGroupLabel,
  listAvailableSaleMonthsFromRollups,
  toArgentinaDayKey,
  toDesignSalesMap,
} from "../domain/sales.ts";
import {
  formatDesignCategoryLabel,
  formatMoneyMicros,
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
  type ViewModel,
  type SalesChannelFilter,
} from "./model.ts";

const SPANISH_MONTHS = [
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
  const monthNum = Number(parts[1] ?? "0");
  const monthName =
    monthNum >= 1 && monthNum <= 12
      ? (SPANISH_MONTHS[monthNum - 1] ?? monthKey)
      : monthKey;
  return `${monthName} ${year}`.trim();
};

const hasStaleRefresh = (model: ViewModel): boolean =>
  model.staleRefreshError !== null && model.staleRefreshError !== undefined;

const renderModalErrorBanner = (h: Html.H<AppMessage>, model: ViewModel) => {
  const saveError = Option.match(model.statusBanner, {
    onNone: () => null,
    onSome: (banner) =>
      banner.tone === "error"
        ? h.div
            .attr("role", "alert")
            .class(
              "rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs font-semibold text-danger"
            )
            .children(banner.message)
        : null,
  });

  const staleError = hasStaleRefresh(model)
    ? h.div
        .attr("role", "alert")
        .class(
          "flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs text-danger"
        )
        .children(
          h.div
            .class("min-w-0 space-y-0.5")
            .children(
              h.p
                .class("font-semibold")
                .children(
                  "No pudimos actualizar los datos de tu taller. Reintentá antes de guardar."
                ),
              h.p.class("opacity-90").children(model.staleRefreshError)
            ),
          Button(h, {
            props: { disabled: Boolean(model.staleRefreshWaiting) },
            onPress: AppMessage.RequestedLoadWorkspace(),
          })
            .class(
              "min-h-8 shrink-0 rounded-lg border border-danger/40 bg-surface px-3 py-1 text-xs font-semibold text-danger hover:bg-danger/5 disabled:opacity-60"
            )
            .children(
              model.staleRefreshWaiting ? "Reintentando..." : "Reintentar"
            )
        )
    : null;

  if (saveError === null && staleError === null) return null;
  return h.div.class("space-y-2").children(saveError, staleError);
};

const renderStockBadge = (h: Html.H<AppMessage>, qty: number) => {
  if (qty <= 0) {
    return h.span.class(ds.badge.neutral).children("Sin stock");
  }
  if (qty <= 2) {
    return h.span.class(ds.badge.low).children(`${qty} en stock`);
  }
  return h.span.class(ds.badge.success).children(`${qty} en stock`);
};

const renderDesignStockCard = (
  h: Html.H<AppMessage>,
  entry: DesignWithRecipe,
  soldQty: number,
  busy: boolean
) => {
  const [coverPhoto] = entry.photos;
  const catLabel = formatDesignCategoryLabel(entry.design.category);
  const qty = entry.design.finishedStockQty;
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
                    .children(
                      soldQty > 0
                        ? `${catLabel} · Podés armar ${entry.canBuild} · ${soldQty} vend.`
                        : `${catLabel} · Podés armar ${entry.canBuild}`
                    )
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
          h.div.class("flex items-center gap-2").children(
            Button(h, {
              props: { disabled: busy },
              onPress: AppMessage.OpenedFinishedStockAdjustModal({
                designId: entry.design.id,
              }),
            })
              .class(`${ds.btn.secondary} min-h-9 px-3 text-xs`)
              .children("Ajustar"),
            Button(h, {
              props: { disabled: busy || qty <= 0 },
              onPress: AppMessage.OpenedSellModal({
                designId: entry.design.id,
              }),
            })
              .class(
                `${ds.btn.primaryPill} min-h-9 px-4 text-xs disabled:opacity-40`
              )
              .children("Vender")
          )
        )
    );
};

const renderSaleRow = (
  h: Html.H<AppMessage>,
  sale: SaleRecord,
  coverPhotoUrl: string | null,
  busy: boolean
) => {
  const isVoided = sale.status === "voided";
  const profitMicros = sale.totalRevenueMicros - sale.totalCostMicros;
  const channelLabel = sale.channel === "direct" ? "Directa" : "A local";
  const channelClass =
    sale.channel === "direct" ? ds.badge.low : ds.badge.neutral;

  return h.li
    .key(sale.id)
    .class(
      `${ds.card.base} flex items-start justify-between gap-3 px-3.5 py-3 text-sm ${
        isVoided ? "opacity-60" : ""
      }`
    )
    .children(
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
                  isVoided
                    ? h.span
                        .class(
                          "rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground"
                        )
                        .children("Anulada")
                    : null,
                  sale.notes
                    ? h.span
                        .class("truncate text-xs text-muted-foreground")
                        .children(sale.notes)
                    : null
                )
            )
        ),
      h.div.class("flex shrink-0 flex-col items-end gap-1 text-right").children(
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
              onPress: AppMessage.RequestedVoidSale({ saleId: sale.id }),
            })
              .class(
                "min-h-7 rounded-lg px-2 py-0.5 text-[11px] font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40"
              )
              .children("Anular")
      )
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
            : "Todavía no tenés piezas listas en stock."
        ),
      h.p
        .class("text-xs text-muted-foreground")
        .children(
          hasSearch
            ? "Probá con otro nombre o activá «Ver también sin stock»."
            : "Cuando armás desde Hacer se suman solas acá, o tocá «+ Ajustar stock» para cargar las que ya tenés hechas."
        ),
      hasSearch
        ? null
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

const renderStockKpiStrip = (
  h: Html.H<AppMessage>,
  summary: ReturnType<typeof computeSalesOverviewFromRollups>,
  selectedMonth: string | null
) => {
  const totalChannelRev =
    summary.directRevenueMicros + summary.wholesaleRevenueMicros;
  const directPct =
    totalChannelRev > 0
      ? Math.round((summary.directRevenueMicros / totalChannelRev) * 100)
      : 0;
  const wholesalePct = totalChannelRev > 0 ? 100 - directPct : 0;

  return h.div
    .class("grid grid-cols-2 gap-3 lg:grid-cols-4")
    .children(
      h.div
        .class(`${ds.card.base} p-3.5 sm:p-4`)
        .children(
          h.p.class("text-xs text-muted-foreground").children("En stock"),
          h.p
            .class("mt-1 text-xl font-bold tracking-tight tabular-nums")
            .children(
              `${summary.inStockUnits} ${summary.inStockUnits === 1 ? "pieza" : "piezas"}`
            ),
          h.p
            .class("mt-0.5 text-xs text-muted-foreground tabular-nums")
            .children(
              `${formatMoneyMicros(summary.inStockValueMicros)} valor est.`
            )
        ),
      h.div
        .class(`${ds.card.base} p-3.5 sm:p-4`)
        .children(
          h.p
            .class("text-xs text-muted-foreground")
            .children(
              selectedMonth
                ? `Vendido (${formatMonthKeyLabel(selectedMonth)})`
                : "Vendido"
            ),
          h.p
            .class("mt-1 text-xl font-bold tracking-tight tabular-nums")
            .children(formatMoneyMicros(summary.soldRevenueMicros)),
          h.p
            .class("mt-0.5 text-xs text-muted-foreground tabular-nums")
            .children(
              `${summary.soldUnits} ${summary.soldUnits === 1 ? "pieza" : "piezas"}`
            )
        ),
      h.div
        .class(`${ds.card.base} p-3.5 sm:p-4`)
        .children(
          h.p
            .class("text-xs text-muted-foreground")
            .children("Ganancia estimada"),
          h.p
            .class(
              `mt-1 text-xl font-bold tracking-tight tabular-nums ${
                summary.soldProfitMicros >= 0 ? "text-success" : "text-danger"
              }`
            )
            .children(
              `${summary.soldProfitMicros >= 0 ? "+" : ""}${formatMoneyMicros(summary.soldProfitMicros)}`
            ),
          h.p
            .class("mt-0.5 text-xs text-muted-foreground tabular-nums")
            .children(
              summary.grossMarginPct === null
                ? "Sin ventas todavía"
                : `${formatArgentinePercent(summary.grossMarginPct)} margen`
            )
        ),
      h.div
        .class(`${ds.card.base} p-3.5 sm:p-4`)
        .children(
          h.p.class("text-xs text-muted-foreground").children("Canales"),
          totalChannelRev > 0
            ? h.div
                .class("mt-2 space-y-2")
                .children(
                  h.div
                    .class(
                      "flex h-2 w-full overflow-hidden rounded-full bg-muted"
                    )
                    .children(
                      h.div
                        .attr("style", `width: ${directPct}%`)
                        .class("h-full bg-primary"),
                      h.div
                        .attr("style", `width: ${wholesalePct}%`)
                        .class("h-full bg-foreground")
                    ),
                  h.div
                    .class(
                      "flex items-center justify-between gap-2 text-[11px] tabular-nums"
                    )
                    .children(
                      h.span
                        .class("font-semibold text-primary-text")
                        .children(
                          `Directa ${formatMoneyMicros(summary.directRevenueMicros)}`
                        ),
                      h.span
                        .class("font-semibold text-foreground")
                        .children(
                          `Local ${formatMoneyMicros(summary.wholesaleRevenueMicros)}`
                        )
                    )
                )
            : h.p
                .class("mt-2 text-xs text-muted-foreground")
                .children("Directa vs. A local")
        )
    );
};

const groupSalesByDate = (
  sales: ReadonlyArray<SaleRecord>,
  serverNowIso: string
) => {
  const grouped: Array<{
    readonly dayKey: string;
    readonly label: string;
    readonly items: Array<SaleRecord>;
  }> = [];
  for (const sale of sales) {
    const dayKey = toArgentinaDayKey(sale.soldAt);
    const label = formatSaleDateGroupLabel(sale.soldAt, serverNowIso);
    const last = grouped.at(-1);
    if (last && last.dayKey === dayKey) {
      last.items.push(sale);
    } else {
      grouped.push({ dayKey, label, items: [sale] });
    }
  }
  return grouped;
};

const renderSalesHistorySection = (
  h: Html.H<AppMessage>,
  model: ViewModel,
  visibleSales: ReadonlyArray<SaleRecord>,
  filteredSoldUnits: number,
  coverByDesignId: ReadonlyMap<string, string | null>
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

  return h.section
    .class(
      `space-y-3 lg:col-span-5 ${
        model.stockTabMode === "sold" ? "block" : "hidden lg:block"
      }`
    )
    .children(
      h.div.class("flex flex-wrap items-center justify-between gap-2").children(
        h.h2
          .class("text-base font-semibold tracking-tight text-foreground")
          .children(`Últimas ventas (${filteredSoldUnits})`),
        h.div.class("flex items-center gap-1.5").children(
          ...channelFilters.map(({ key, label }) => {
            const active = model.salesChannelFilter === key;
            return Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.SelectedSalesChannelFilter({ channel: key }),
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
          model.staleRefreshError !== null &&
          model.staleRefreshError !== undefined &&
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
              h.p
                .class("text-xs text-muted-foreground")
                .children(
                  "Cuando vendas una pieza, tocá «Vender» en tu stock para sumar facturación y ganancia."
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
                          model.busy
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
    );
};

export function renderStockView(h: Html.H<AppMessage>, model: ViewModel) {
  const { designs, sales, salesMonthlyRollups, salesDesignTotals } =
    model.workspace;
  const availableMonths =
    listAvailableSaleMonthsFromRollups(salesMonthlyRollups);
  const selectedMonth =
    model.salesMonthFilter && availableMonths.includes(model.salesMonthFilter)
      ? model.salesMonthFilter
      : null;

  const summary = computeSalesOverviewFromRollups(
    designs,
    salesMonthlyRollups,
    selectedMonth
  );
  const filteredSoldUnits = computeFilteredSoldUnitsFromRollups(
    salesMonthlyRollups,
    model.salesChannelFilter,
    selectedMonth
  );

  const designSalesMap = toDesignSalesMap(salesDesignTotals);
  const soldQtyByDesign = new Map<string, number>();
  for (const [designId, totals] of designSalesMap.entries()) {
    soldQtyByDesign.set(designId, totals.soldQty);
  }

  const coverByDesignId = new Map<string, string | null>();
  for (const entry of designs) {
    coverByDesignId.set(entry.design.id, entry.photos[0]?.url ?? null);
  }

  const normalizedQuery = normalizeSearchText(model.stockSearch);
  const stockEntries = designs
    .filter((entry) => {
      if (!model.stockShowZero && entry.design.finishedStockQty <= 0) {
        return false;
      }
      if (!normalizedQuery) return true;
      const haystack = normalizeSearchText(
        `${entry.design.name} ${entry.design.sku} ${formatDesignCategoryLabel(entry.design.category)} ${entry.design.notes}`
      );
      return haystack.includes(normalizedQuery);
    })
    .toSorted((a, b) => {
      if (b.design.finishedStockQty !== a.design.finishedStockQty) {
        return b.design.finishedStockQty - a.design.finishedStockQty;
      }
      return a.design.name.localeCompare(b.design.name);
    });

  const visibleSales = filterSales(sales, {
    channel: model.salesChannelFilter,
    monthKey: selectedMonth,
    includeVoided: true,
  });

  const stockSection = h.section
    .class(
      `space-y-3 lg:col-span-7 ${
        model.stockTabMode === "in_stock" ? "block" : "hidden lg:block"
      }`
    )
    .children(
      h.div.class("flex flex-wrap items-center justify-between gap-2").children(
        h.h2
          .class("text-base font-semibold tracking-tight text-foreground")
          .children(`Listas para vender (${summary.inStockUnits})`),
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ToggledStockShowZero(),
        })
          .class(
            `min-h-8 rounded-full border px-3 py-1 text-xs font-semibold transition ${
              model.stockShowZero
                ? "border-primary/40 bg-accent text-accent-foreground"
                : "border-border bg-surface text-muted-foreground hover:bg-muted"
            }`
          )
          .children(
            model.stockShowZero ? "Ocultar sin stock" : "Ver también sin stock"
          )
      ),
      renderSearchField(h, {
        value: model.stockSearch,
        ariaLabel: "Buscar modelo en stock",
        placeholder: "Buscar modelo...",
        onUpdate: (value) => AppMessage.UpdatedStockSearch({ value }),
      }),
      renderStockEmptyOrList(h, designs, stockEntries, soldQtyByDesign, model)
    );

  const salesSection = renderSalesHistorySection(
    h,
    model,
    visibleSales,
    filteredSoldUnits,
    coverByDesignId
  );

  return h.div.class("space-y-5").children(
    h.div.class("flex flex-wrap items-center justify-between gap-3").children(
      h.h1
        .class("text-xl font-semibold tracking-tight text-foreground")
        .children("Stock y ventas"),
      h.div.class("flex flex-wrap items-center gap-2").children(
        availableMonths.length > 0
          ? h.select
              .attr("aria-label", "Filtrar ventas por mes")
              .prop("value", selectedMonth ?? "")
              .on("change", ({ value }) =>
                AppMessage.SelectedSalesMonthFilter({ monthKey: value })
              )
              .class(
                "min-h-9 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-foreground"
              )
              .children(
                h.option.attr("value", "").children("Todo el historial"),
                ...availableMonths.map((mk) =>
                  h.option
                    .key(mk)
                    .attr("value", mk)
                    .children(formatMonthKeyLabel(mk))
                )
              )
          : null,
        designs.length > 0
          ? Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.OpenedFinishedStockAdjustModal({
                designId: designs[0]?.design.id ?? null,
              }),
            })
              .class(`${ds.btn.secondary} min-h-9 px-3.5 text-xs`)
              .children("+ Ajustar stock")
          : null
      )
    ),

    renderStockKpiStrip(h, summary, selectedMonth),

    h.div
      .attr("role", "tablist")
      .attr("aria-label", "Ver stock o ventas")
      .class(`${ds.segmented.track2} lg:hidden`)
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
          .children(`En stock (${summary.inStockUnits})`),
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

    h.div
      .class(
        "space-y-5 lg:grid lg:grid-cols-12 lg:items-start lg:gap-5 lg:space-y-0"
      )
      .children(stockSection, salesSection)
  );
}

const getSellQtyError = (
  isQtyInvalid: boolean,
  isQtyOverStock: boolean,
  availableQty: number
): string | null => {
  if (isQtyInvalid) return "Ingresá un número entero mayor a 0.";
  if (isQtyOverStock) return `Solo tenés ${availableQty} en stock.`;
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

export function renderSellModal(h: Html.H<AppMessage>, model: ViewModel) {
  const form = model.sellForm;
  if (!form.open || !form.designId) return null;

  const entry = model.workspace.designs.find(
    (d) => d.design.id === form.designId
  );
  if (!entry) return null;

  const availableQty = entry.design.finishedStockQty;
  const maxQty = Math.max(1, availableQty);
  const qtyOpt = parseStrictPositiveInt(form.quantity);
  const enteredQty = Option.getOrElse(qtyOpt, () => 0);
  const isQtyInvalid = Option.isNone(qtyOpt);
  const isQtyOverStock = !isQtyInvalid && enteredQty > availableQty;
  const qtyErrorMessage = getSellQtyError(
    isQtyInvalid,
    isQtyOverStock,
    availableQty
  );

  const unitPriceOpt = toCostMicrosChecked(form.unitPrice);
  const unitPriceMicros = Option.getOrElse(unitPriceOpt, () => 0);
  const totalRevenueMicros = unitPriceMicros * enteredQty;
  const totalCostMicros = entry.unitCostMicros * enteredQty;
  const profitMicros = totalRevenueMicros - totalCostMicros;

  const [coverPhoto] = entry.photos;

  return h.div
    .attr("role", "dialog")
    .attr("aria-modal", "true")
    .attr("aria-label", `Vender ${entry.design.name}`)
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
                      .children(`Vender ${entry.design.name}`),
                    h.p
                      .class("text-xs text-muted-foreground tabular-nums")
                      .children(
                        `${availableQty} ${availableQty === 1 ? "disponible" : "disponibles"} en stock`
                      )
                  )
              ),
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ClosedSellModal(),
            })
              .attr("aria-label", "Cerrar")
              .class(
                "min-h-9 min-w-9 rounded-full bg-muted text-sm font-semibold text-muted-foreground hover:text-foreground"
              )
              .children("×")
          ),

          h.div.class("space-y-1.5").children(
            h.div.class("flex items-center justify-between gap-3").children(
              h.span
                .class("text-sm font-medium text-foreground")
                .children("Cantidad"),
              h.div
                .class(
                  "flex items-center rounded-xl border border-border bg-background"
                )
                .children(
                  Button(h, {
                    props: {
                      disabled: model.busy || enteredQty <= 1,
                    },
                    onPress: AppMessage.SteppedSellQty({ delta: -1 }),
                  })
                    .attr("aria-label", "Restar cantidad")
                    .class(
                      "min-h-10 min-w-10 text-base font-bold hover:bg-muted disabled:opacity-40"
                    )
                    .children("−"),
                  Input(h, {
                    props: { value: form.quantity, disabled: model.busy },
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
                    .class(
                      "min-h-10 w-14 bg-transparent text-center text-base font-semibold tabular-nums"
                    ),
                  Button(h, {
                    props: {
                      disabled:
                        model.busy ||
                        (!isQtyInvalid && enteredQty >= availableQty),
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
          ),

          renderSellChannelSelector(h, entry, form.channel, model.busy),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span
              .class("text-muted-foreground")
              .children("Precio unitario ($)"),
            Input(h, {
              props: { value: form.unitPrice, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedSellField({ field: "unitPrice", value }),
            })
              .attr("type", "number")
              .attr("step", "any")
              .attr("min", "0")
              .attr("placeholder", "Ej: 24000")
              .class(
                `${ds.input.base} min-h-10 w-full px-3 text-base font-semibold tabular-nums`
              )
          ),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span
              .class("text-muted-foreground")
              .children("Nota o cliente (opcional)"),
            Input(h, {
              props: { value: form.notes, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedSellField({ field: "notes", value }),
            })
              .attr("placeholder", "Ej: Feria Palermo — Sofía")
              .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
          ),

          h.div
            .class(
              "flex items-center justify-between gap-2 rounded-xl bg-background px-3.5 py-2.5 text-sm tabular-nums"
            )
            .children(
              h.span
                .class("font-semibold text-foreground")
                .children(
                  isQtyInvalid
                    ? "Total: —"
                    : `Total: ${formatMoneyMicros(totalRevenueMicros)}`
                ),
              h.span
                .class(
                  `font-semibold ${
                    profitMicros >= 0 ? "text-success" : "text-danger"
                  }`
                )
                .children(
                  isQtyInvalid
                    ? "Ganancia: —"
                    : `Ganancia: ${profitMicros >= 0 ? "+" : ""}${formatMoneyMicros(profitMicros)}`
                )
            ),

          renderModalErrorBanner(h, model),

          Button(h, {
            props: {
              disabled:
                model.busy ||
                hasStaleRefresh(model) ||
                availableQty <= 0 ||
                isQtyInvalid ||
                isQtyOverStock ||
                Option.isNone(unitPriceOpt),
            },
            onPress: AppMessage.SubmittedSale(),
          })
            .class(
              `${ds.btn.primaryPill} min-h-11 w-full text-sm disabled:opacity-45`
            )
            .children("Confirmar venta")
        )
    );
}

export function renderFinishedStockAdjustModal(
  h: Html.H<AppMessage>,
  model: ViewModel
) {
  const form = model.finishedStockAdjustForm;
  if (!form.open) return null;

  const { designs } = model.workspace;
  const selectedDesign =
    designs.find((d) => d.design.id === form.designId) ?? designs[0] ?? null;
  const currentQty = selectedDesign
    ? selectedDesign.design.finishedStockQty
    : 0;
  const amountOpt = parseStrictPositiveInt(form.amount);
  const isAmountInvalid = Option.isNone(amountOpt);
  const enteredAmount = Option.getOrElse(amountOpt, () => 0);
  const delta = form.direction === "add" ? enteredAmount : -enteredAmount;
  const projectedQty = currentQty + delta;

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
                .children("Ajustar stock terminado"),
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
                      `${d.design.name} (${d.design.finishedStockQty} en stock)`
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
                .children("Cantidad"),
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
                    .attr("aria-label", "Cantidad a ajustar")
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
            isAmountInvalid
              ? h.p
                  .class("text-right text-xs font-semibold text-danger")
                  .children("Ingresá un número entero mayor a 0.")
              : null
          ),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span
              .class("text-muted-foreground")
              .children("Motivo o nota (opcional)"),
            Input(h, {
              props: { value: form.notes, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedFinishedStockAdjustField({
                  field: "notes",
                  value,
                }),
            })
              .attr(
                "placeholder",
                "Ej: Stock inicial ya armado, regalo, recuento"
              )
              .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
          ),

          h.div
            .class(
              "flex items-center justify-between gap-2 rounded-xl bg-background px-3.5 py-2.5 text-xs tabular-nums"
            )
            .children(
              h.span
                .class("text-muted-foreground")
                .children(`Stock actual: ${currentQty}`),
              h.span
                .class(
                  `font-semibold ${
                    projectedQty < 0 ? "text-danger" : "text-foreground"
                  }`
                )
                .children(
                  isAmountInvalid
                    ? "Quedará en: —"
                    : `Quedará en: ${projectedQty}`
                )
            ),

          renderModalErrorBanner(h, model),

          Button(h, {
            props: {
              disabled:
                model.busy ||
                hasStaleRefresh(model) ||
                !selectedDesign ||
                isAmountInvalid ||
                projectedQty < 0,
            },
            onPress: AppMessage.SubmittedFinishedStockAdjust(),
          })
            .class(
              `${ds.btn.primaryPill} min-h-11 w-full text-sm disabled:opacity-45`
            )
            .children("Guardar ajuste")
        )
    );
}
