import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";
import { Option } from "effect";

import {
  MAX_NAME_LEN,
  MAX_NOTES_LEN,
  SHOP_EXPENSE_CATEGORY_LABELS,
  formatMoneyMicros,
  formatQtyWithUnit,
  formatUnitShort,
  type DesignWithRecipe,
  type Material,
  type ShopExpenseCategory,
} from "../domain/types.ts";
import { ds } from "./designSystem.ts";
import {
  AppMessage,
  computeDraftRecipeCostMicros,
  effectiveDraftRecipeLines,
  filterRecipeMaterials,
  formatMaterialOptionLabel,
  parseStrictPositiveInt,
  toCostMicrosChecked,
  toQtyMillisChecked,
  type CommissionFormState,
  type ViewModel,
} from "./model.ts";
import { renderRequiredLabel } from "./shared.ts";

const computeCommissionMissingFields = (
  form: CommissionFormState,
  qtyOpt: Option.Option<number>,
  unitPriceOpt: Option.Option<number>
): ReadonlyArray<string> => {
  const missing: Array<string> = [];
  if (form.clientName.trim().length === 0) missing.push("clienta");
  if (form.kind === "custom" && form.title.trim().length === 0) {
    missing.push("descripción");
  }
  if (Option.isNone(qtyOpt)) missing.push("cantidad");
  if (Option.isNone(unitPriceOpt)) missing.push("precio unitario");
  if (form.kind === "custom") {
    const pendingMatId = form.addMaterialId.trim();
    const pendingQtyRaw = form.addQty.trim();
    if (pendingMatId.length > 0 && pendingQtyRaw.length === 0) {
      missing.push("cantidad del insumo elegido");
    } else if (
      pendingMatId.length > 0 &&
      Option.isNone(toQtyMillisChecked(pendingQtyRaw))
    ) {
      missing.push("cantidad del insumo elegido");
    } else if (pendingMatId.length === 0 && pendingQtyRaw.length > 0) {
      missing.push("insumo para esa cantidad");
    }
    if (
      form.materials.some((line) => Option.isNone(toQtyMillisChecked(line.qty)))
    ) {
      missing.push("cantidades de insumos");
    }
  }
  return missing;
};

export const hasStaleRefresh = (model: ViewModel): boolean =>
  Boolean(model.staleRefreshError);

export const renderModalErrorBanner = (
  h: Html.H<AppMessage>,
  model: ViewModel
) => {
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

const EXPENSE_CATEGORIES: ReadonlyArray<ShopExpenseCategory> = [
  "packaging",
  "shipping",
  "local_fee",
  "other",
];

const transferRowClass = (over: boolean, qty: number): string => {
  if (over) return "border-danger/50 bg-danger/5";
  if (qty > 0) return "border-primary/40 bg-accent/40";
  return "border-border bg-background";
};

const transferSubmitLabel = (busy: boolean, isToLocal: boolean): string => {
  if (busy) return "Moviendo...";
  return isToLocal ? "Llevar al local" : "Traer al taller";
};

const renderLocalTransferRow = (
  h: Html.H<AppMessage>,
  entry: DesignWithRecipe,
  rawQty: string,
  isToLocal: boolean,
  busy: boolean
) => {
  const avail = isToLocal
    ? entry.design.finishedStockQty
    : entry.design.localStockQty;
  const parsed = Math.trunc(Number(rawQty));
  const qty = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  const over = qty > avail;
  const locationLabel = isToLocal ? "en taller" : "en el local";

  return h.div
    .key(`ltr-${entry.design.id}`)
    .class(
      `flex items-center justify-between gap-3 rounded-xl border p-2.5 ${transferRowClass(over, qty)}`
    )
    .children(
      h.div
        .class("min-w-0")
        .children(
          h.p
            .class("truncate text-sm font-semibold text-foreground")
            .children(entry.design.name),
          h.p
            .class(
              `text-xs tabular-nums ${over ? "font-semibold text-danger" : "text-muted-foreground"}`
            )
            .children(
              over
                ? `Solo tenés ${avail} ${locationLabel}`
                : `${avail} ${locationLabel}`
            )
        ),
      h.div
        .class(
          "flex shrink-0 items-center rounded-xl border border-border bg-surface"
        )
        .children(
          Button(h, {
            props: { disabled: busy || qty <= 0 },
            onPress: AppMessage.SteppedLocalTransferQty({
              designId: entry.design.id,
              delta: -1,
            }),
          })
            .attr("aria-label", `Restar ${entry.design.name}`)
            .class(
              "min-h-9 min-w-9 text-sm font-bold hover:bg-muted disabled:opacity-40"
            )
            .children("−"),
          Input(h, {
            props: { value: rawQty, disabled: busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedLocalTransferQty({
                designId: entry.design.id,
                value,
              }),
          })
            .attr("type", "number")
            .attr("min", "0")
            .attr("max", String(avail))
            .attr("step", "1")
            .attr("placeholder", "0")
            .attr("aria-label", `Cantidad ${entry.design.name}`)
            .class(
              "min-h-9 w-12 bg-transparent text-center text-sm font-semibold tabular-nums"
            ),
          Button(h, {
            props: { disabled: busy || qty >= avail },
            onPress: AppMessage.SteppedLocalTransferQty({
              designId: entry.design.id,
              delta: 1,
            }),
          })
            .attr("aria-label", `Sumar ${entry.design.name}`)
            .class(
              "min-h-9 min-w-9 text-sm font-bold hover:bg-muted disabled:opacity-40"
            )
            .children("+")
        )
    );
};

const hasSelectedTransferQty = (raw: string | undefined): boolean => {
  const trimmed = (raw ?? "").trim();
  return trimmed.length > 0 && trimmed !== "0";
};

const summarizeLocalTransfer = (
  visibleDesigns: ReadonlyArray<DesignWithRecipe>,
  quantities: Readonly<Record<string, string>>,
  isToLocal: boolean
) => {
  let totalSelectedUnits = 0;
  let totalSelectedValueMicros = 0;
  let hasOverLimit = false;
  const visibleIds = new Set<string>();

  for (const entry of visibleDesigns) {
    visibleIds.add(entry.design.id);
    const raw = quantities[entry.design.id] ?? "";
    const qtyOpt = parseStrictPositiveInt(raw);
    if (Option.isSome(qtyOpt)) {
      const avail = isToLocal
        ? entry.design.finishedStockQty
        : entry.design.localStockQty;
      if (qtyOpt.value > avail) {
        hasOverLimit = true;
      }
      totalSelectedUnits += qtyOpt.value;
      const unitVal =
        entry.design.wholesalePriceMicros ??
        entry.design.retailPriceMicros ??
        entry.unitCostMicros;
      totalSelectedValueMicros += qtyOpt.value * unitVal;
    }
  }
  for (const [designId, raw] of Object.entries(quantities)) {
    if (!visibleIds.has(designId) && hasSelectedTransferQty(raw)) {
      hasOverLimit = true;
    }
  }
  return { totalSelectedUnits, totalSelectedValueMicros, hasOverLimit };
};

export function renderLocalTransferModal(
  h: Html.H<AppMessage>,
  model: ViewModel
) {
  const form = model.localTransferForm;
  if (!form.open) return null;

  const isToLocal = form.direction === "to_local";
  const eligibleDesigns = model.workspace.designs.filter((entry) => {
    const avail = isToLocal
      ? entry.design.finishedStockQty
      : entry.design.localStockQty;
    return (
      avail > 0 || hasSelectedTransferQty(form.quantities[entry.design.id])
    );
  });
  const { totalSelectedUnits, totalSelectedValueMicros, hasOverLimit } =
    summarizeLocalTransfer(eligibleDesigns, form.quantities, isToLocal);

  return h.div
    .attr("role", "dialog")
    .attr("aria-modal", "true")
    .attr(
      "aria-label",
      isToLocal ? "Llevar piezas al local" : "Traer piezas al taller"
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
          h.div.class("flex items-start justify-between gap-3").children(
            h.div.children(
              h.h2
                .class("text-base font-semibold text-foreground")
                .children(
                  isToLocal
                    ? "Llevar piezas al local"
                    : "Traer piezas al taller"
                ),
              h.p
                .class("text-xs text-muted-foreground")
                .children(
                  isToLocal
                    ? "Marcá qué piezas dejás en consignación. Siguen siendo tuyas hasta que se vendan."
                    : "Devolvé piezas que trajiste de vuelta del local a tu taller."
                )
            ),
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ClosedLocalTransferModal(),
            })
              .attr("aria-label", "Cerrar")
              .class(
                "min-h-9 min-w-9 rounded-full bg-muted text-sm font-semibold text-muted-foreground hover:text-foreground"
              )
              .children("×")
          ),

          eligibleDesigns.length === 0
            ? h.div
                .class(`${ds.card.empty} space-y-2 p-4 text-center`)
                .children(
                  h.p
                    .class("text-sm font-medium text-foreground")
                    .children(
                      isToLocal
                        ? "No tenés piezas listas en taller para llevar."
                        : "No tenés piezas en el local para traer."
                    ),
                  h.p
                    .class("text-xs text-muted-foreground")
                    .children(
                      isToLocal
                        ? "Armá piezas desde Hacer o cargalas con «+ Ajustar stock»."
                        : "Cuando lleves piezas al local van a aparecer acá."
                    )
                )
            : h.div
                .class("max-h-72 space-y-2 overflow-y-auto pr-0.5")
                .children(
                  ...eligibleDesigns.map((entry) =>
                    renderLocalTransferRow(
                      h,
                      entry,
                      form.quantities[entry.design.id] ?? "",
                      isToLocal,
                      model.busy
                    )
                  )
                ),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span.class("text-muted-foreground").children("Nota (opcional)"),
            Input(h, {
              props: { value: form.notes, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedLocalTransferNotes({ value }),
            })
              .attr("maxlength", String(MAX_NOTES_LEN))
              .attr(
                "placeholder",
                isToLocal
                  ? "Ej: Reposición de diciembre, showroom..."
                  : "Ej: Traje para venta directa..."
              )
              .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
          ),

          totalSelectedUnits > 0
            ? h.div
                .class(
                  "flex items-center justify-between rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs tabular-nums"
                )
                .children(
                  h.span
                    .class("font-semibold text-foreground")
                    .children(
                      `${totalSelectedUnits} ${totalSelectedUnits === 1 ? "pieza" : "piezas"}`
                    ),
                  h.span
                    .class("text-muted-foreground")
                    .children(
                      `Valor estimado ${formatMoneyMicros(totalSelectedValueMicros)}`
                    )
                )
            : null,

          eligibleDesigns.length > 0 &&
            totalSelectedUnits <= 0 &&
            !hasOverLimit &&
            !model.busy &&
            !hasStaleRefresh(model)
            ? h.p
                .class("text-xs text-muted-foreground")
                .children("Elegí al menos 1 pieza para mover.")
            : null,

          renderModalErrorBanner(h, model),

          h.div.class("flex items-center gap-2 pt-1").children(
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ClosedLocalTransferModal(),
            })
              .class(`${ds.btn.secondary} min-h-11 flex-1 text-sm`)
              .children("Cancelar"),
            Button(h, {
              props: {
                disabled:
                  model.busy ||
                  hasStaleRefresh(model) ||
                  totalSelectedUnits <= 0 ||
                  hasOverLimit,
              },
              onPress: AppMessage.SubmittedLocalTransfer(),
            })
              .class(
                `${ds.btn.primaryBlock} min-h-11 flex-1 text-sm disabled:opacity-40`
              )
              .children(transferSubmitLabel(model.busy, isToLocal))
          )
        )
    );
}

const renderCustomCommissionMaterialPicker = (
  h: Html.H<AppMessage>,
  form: CommissionFormState,
  materials: ReadonlyArray<Material>,
  materialsById: ReadonlyMap<string, Material>,
  customMaterialsCostMicros: number,
  effectiveLinesCount: number,
  busy: boolean
) => {
  const availableMaterials = filterRecipeMaterials(
    materials.filter(
      (m) => !form.materials.some((line) => line.materialId === m.id)
    ),
    form.addMaterialQuery
  );
  const selectedAddMat = materialsById.get(form.addMaterialId) ?? null;

  return h.div
    .class("space-y-2 rounded-xl border border-border bg-background p-3")
    .children(
      h.div
        .class("flex items-center justify-between gap-2")
        .children(
          h.span
            .class("text-xs font-semibold text-foreground")
            .children("Insumos del encargo (total, opcional)"),
          h.span
            .class("text-[11px] font-medium text-muted-foreground tabular-nums")
            .children(
              effectiveLinesCount > 0
                ? `Costo ${formatMoneyMicros(customMaterialsCostMicros)}`
                : "Se descuentan al armar"
            )
        ),

      form.materials.length > 0
        ? h.div.class("space-y-1.5").children(
            ...form.materials.map((line) => {
              const mat = materialsById.get(line.materialId);
              return h.div
                .key(`com-mat-${line.materialId}`)
                .class(
                  "flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs"
                )
                .children(
                  h.span
                    .class("min-w-0 truncate font-medium")
                    .children(
                      mat
                        ? `${mat.name} (${formatUnitShort(mat.unit)})`
                        : line.materialId
                    ),
                  h.div.class("flex shrink-0 items-center gap-1.5").children(
                    Input(h, {
                      props: { value: line.qty, disabled: busy },
                      onUpdate: ({ value }) =>
                        AppMessage.UpdatedCommissionMaterialQty({
                          materialId: line.materialId,
                          value,
                        }),
                    })
                      .attr(
                        "aria-label",
                        mat ? `Cantidad de ${mat.name}` : "Cantidad del insumo"
                      )
                      .attr("aria-required", "true")
                      .attr("type", "number")
                      .attr("step", "any")
                      .attr("min", "0")
                      .class(
                        `${ds.input.compact} min-h-8 w-16 px-2 text-center text-xs tabular-nums`
                      ),
                    Button(h, {
                      props: { disabled: busy },
                      onPress: AppMessage.RemovedCommissionMaterialLine({
                        materialId: line.materialId,
                      }),
                    })
                      .attr("aria-label", "Quitar insumo")
                      .class(
                        "min-h-8 min-w-8 rounded-lg text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-danger"
                      )
                      .children("×")
                  )
                );
            })
          )
        : null,

      h.div.class("relative space-y-2").children(
        h.div.class("flex items-end gap-2").children(
          h.label.class("block min-w-0 flex-1 space-y-1").children(
            h.span
              .class("block text-[11px] font-medium text-muted-foreground")
              .children("Insumo"),
            Input(h, {
              props: { value: form.addMaterialQuery, disabled: busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedCommissionField({
                  field: "addMaterialQuery",
                  value,
                }),
            })
              .on("focus", () => AppMessage.OpenedCommissionMaterialPicker())
              .attr("aria-label", "Insumo")
              .attr("placeholder", "Buscar insumo...")
              .class(
                `${ds.input.compact} min-h-9 w-full bg-surface px-2.5 text-xs`
              )
          ),
          h.label.class("block space-y-1").children(
            h.span
              .class("block text-[11px] font-medium text-muted-foreground")
              .children(
                form.addMaterialId.trim().length > 0
                  ? renderRequiredLabel(h, "Cantidad")
                  : "Cantidad"
              ),
            h.div.class("flex items-center gap-1").children(
              Input(h, {
                props: { value: form.addQty, disabled: busy },
                onUpdate: ({ value }) =>
                  AppMessage.UpdatedCommissionField({
                    field: "addQty",
                    value,
                  }),
              })
                .attr("aria-label", "Cantidad de insumo")
                .attr(
                  "aria-required",
                  form.addMaterialId.trim().length > 0 ? "true" : "false"
                )
                .attr("type", "number")
                .attr("step", "any")
                .attr("min", "0")
                .attr("placeholder", "Ej: 1")
                .class(
                  `${ds.input.compact} min-h-9 w-18 bg-surface px-2 text-center text-xs tabular-nums`
                ),
              selectedAddMat
                ? h.span
                    .class("text-[11px] font-medium text-muted-foreground")
                    .children(formatUnitShort(selectedAddMat.unit))
                : null
            )
          ),
          Button(h, {
            props: {
              disabled:
                busy ||
                form.addMaterialId.trim().length === 0 ||
                form.addQty.trim().length === 0,
            },
            onPress: AppMessage.AddedCommissionMaterialLine(),
          })
            .class(`${ds.btn.soft} min-h-9 px-2.5 text-xs disabled:opacity-40`)
            .children("+ Sumar")
        ),
        form.addMaterialOpen && availableMaterials.length > 0
          ? h.div
              .class(
                "max-h-36 overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-md"
              )
              .children(
                ...availableMaterials.slice(0, 12).map((mat) =>
                  Button(h, {
                    props: { disabled: busy },
                    onPress: AppMessage.SelectedCommissionMaterialOption({
                      materialId: mat.id,
                    }),
                  })
                    .key(`com-opt-${mat.id}`)
                    .class(
                      "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-muted"
                    )
                    .children(
                      h.span
                        .class("truncate font-medium")
                        .children(formatMaterialOptionLabel(mat)),
                      h.span
                        .class(
                          "shrink-0 text-[11px] text-muted-foreground tabular-nums"
                        )
                        .children(
                          formatQtyWithUnit(mat.stockQtyMillis, mat.unit)
                        )
                    )
                )
              )
          : null
      ),

      effectiveLinesCount === 0
        ? h.label.class("block space-y-1 pt-1 text-xs font-medium").children(
            h.span
              .class("text-muted-foreground")
              .children(
                "O costo total estimado de insumos ($) si no los detallás"
              ),
            Input(h, {
              props: { value: form.manualCost, disabled: busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedCommissionField({
                  field: "manualCost",
                  value,
                }),
            })
              .attr("type", "number")
              .attr("step", "any")
              .attr("min", "0")
              .attr("placeholder", "Ej: 6500")
              .class(
                `${ds.input.compact} min-h-9 w-full bg-surface px-2.5 text-xs tabular-nums`
              )
          )
        : null
    );
};

const computeCommissionEstCost = (
  kind: CommissionFormState["kind"],
  selectedDesign: DesignWithRecipe | null,
  qty: number,
  effectiveLinesCount: number,
  customMaterialsCostMicros: number,
  manualCostMicros: number
): number => {
  if (kind === "catalog") {
    return (selectedDesign?.unitCostMicros ?? 0) * qty;
  }
  if (effectiveLinesCount > 0) {
    return customMaterialsCostMicros;
  }
  return manualCostMicros;
};

export function renderCommissionModal(h: Html.H<AppMessage>, model: ViewModel) {
  const form = model.commissionForm;
  if (!form.open) return null;

  const { designs, materials } = model.workspace;
  const materialsById = new Map(materials.map((m) => [m.id, m]));
  const selectedDesign =
    designs.find((d) => d.design.id === form.designId) ?? designs[0] ?? null;

  const qtyOpt = parseStrictPositiveInt(form.quantity);
  const qty = Option.getOrElse(qtyOpt, () => 1);
  const unitPriceOpt = toCostMicrosChecked(form.unitPrice);
  const unitPriceMicros = Option.getOrElse(unitPriceOpt, () => 0);
  const totalPriceMicros = unitPriceMicros * qty;

  const effectiveCustomLines = effectiveDraftRecipeLines(
    form.materials,
    form.addMaterialId,
    form.addQty
  );
  const customMaterialsCostMicros = computeDraftRecipeCostMicros(
    effectiveCustomLines,
    materialsById
  );
  const manualCostMicros = Option.getOrElse(
    toCostMicrosChecked(form.manualCost),
    () => 0
  );
  const estimatedCostMicros = computeCommissionEstCost(
    form.kind,
    selectedDesign,
    qty,
    effectiveCustomLines.length,
    customMaterialsCostMicros,
    manualCostMicros
  );
  const estimatedProfitMicros = totalPriceMicros - estimatedCostMicros;
  const missingFields = computeCommissionMissingFields(
    form,
    qtyOpt,
    unitPriceOpt
  );
  const canSubmit =
    !model.busy && !hasStaleRefresh(model) && missingFields.length === 0;

  return h.div
    .attr("role", "dialog")
    .attr("aria-modal", "true")
    .attr("aria-label", "Nuevo encargo")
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
                .children("Nuevo encargo (venta directa)"),
              h.p
                .class("text-xs text-muted-foreground")
                .children(
                  "Anotá el pedido de una clienta: puede ser un modelo tuyo o una pieza única a medida."
                )
            ),
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ClosedCommissionModal(),
            })
              .attr("aria-label", "Cerrar")
              .class(
                "min-h-9 min-w-9 rounded-full bg-muted text-sm font-semibold text-muted-foreground hover:text-foreground"
              )
              .children("×")
          ),

          h.div.class(ds.segmented.track).children(
            Button(h, {
              props: { disabled: model.busy || designs.length === 0 },
              onPress: AppMessage.SelectedCommissionKind({ kind: "catalog" }),
            })
              .class(ds.segmented.item(form.kind === "catalog"))
              .children("Modelo del catálogo"),
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.SelectedCommissionKind({ kind: "custom" }),
            })
              .class(ds.segmented.item(form.kind === "custom"))
              .children("A medida")
          ),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span
              .class("text-muted-foreground")
              .children(renderRequiredLabel(h, "Clienta")),
            Input(h, {
              props: { value: form.clientName, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedCommissionField({
                  field: "clientName",
                  value,
                }),
            })
              .attr("aria-label", "Clienta")
              .attr("aria-required", "true")
              .attr("maxlength", String(MAX_NAME_LEN))
              .attr("placeholder", "Ej: Martina G., Sofi de IG...")
              .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
          ),

          form.kind === "catalog"
            ? h.label.class("block space-y-1 text-xs font-medium").children(
                h.span
                  .class("text-muted-foreground")
                  .children(renderRequiredLabel(h, "Modelo")),
                h.select
                  .attr("aria-label", "Modelo del encargo")
                  .attr("aria-required", "true")
                  .prop("value", selectedDesign?.design.id ?? "")
                  .on("change", ({ value }) =>
                    AppMessage.UpdatedCommissionField({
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
                        .key(`com-des-${d.design.id}`)
                        .attr("value", d.design.id)
                        .children(
                          `${d.design.name} (costo ${formatMoneyMicros(d.unitCostMicros)})`
                        )
                    )
                  )
              )
            : h.div.class("space-y-3").children(
                h.label.class("block space-y-1 text-xs font-medium").children(
                  h.span
                    .class("text-muted-foreground")
                    .children(
                      renderRequiredLabel(h, "Descripción de la pieza")
                    ),
                  Input(h, {
                    props: { value: form.title, disabled: model.busy },
                    onUpdate: ({ value }) =>
                      AppMessage.UpdatedCommissionField({
                        field: "title",
                        value,
                      }),
                  })
                    .attr("aria-label", "Descripción de la pieza")
                    .attr("aria-required", "true")
                    .attr("maxlength", String(MAX_NAME_LEN))
                    .attr("placeholder", "Ej: Pulsera piedra verde + dije luna")
                    .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
                ),
                renderCustomCommissionMaterialPicker(
                  h,
                  form,
                  materials,
                  materialsById,
                  customMaterialsCostMicros,
                  effectiveCustomLines.length,
                  model.busy
                )
              ),

          h.div.class("grid grid-cols-2 gap-3").children(
            h.label.class("block space-y-1 text-xs font-medium").children(
              h.span
                .class("text-muted-foreground")
                .children(renderRequiredLabel(h, "Precio unitario ($)")),
              Input(h, {
                props: { value: form.unitPrice, disabled: model.busy },
                onUpdate: ({ value }) =>
                  AppMessage.UpdatedCommissionField({
                    field: "unitPrice",
                    value,
                  }),
              })
                .attr("aria-label", "Precio unitario ($)")
                .attr("aria-required", "true")
                .attr("type", "number")
                .attr("step", "any")
                .attr("min", "0")
                .attr("placeholder", "Ej: 28000")
                .class(
                  `${ds.input.base} min-h-10 w-full px-3 text-sm font-semibold tabular-nums`
                )
            ),
            h.label.class("block space-y-1 text-xs font-medium").children(
              h.span
                .class("text-muted-foreground")
                .children(renderRequiredLabel(h, "Cantidad de piezas")),
              Input(h, {
                props: { value: form.quantity, disabled: model.busy },
                onUpdate: ({ value }) =>
                  AppMessage.UpdatedCommissionField({
                    field: "quantity",
                    value,
                  }),
              })
                .attr("aria-label", "Cantidad de piezas")
                .attr("aria-required", "true")
                .attr("type", "number")
                .attr("min", "1")
                .attr("step", "1")
                .class(
                  `${ds.input.base} min-h-10 w-full px-3 text-sm font-semibold tabular-nums`
                )
            )
          ),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span
              .class("text-muted-foreground")
              .children("Detalle o medida (opcional)"),
            Input(h, {
              props: { value: form.notes, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedCommissionField({ field: "notes", value }),
            })
              .attr("maxlength", String(MAX_NOTES_LEN))
              .attr("placeholder", "Ej: 42 cm, broche dorado, sin níquel...")
              .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
          ),

          h.div
            .class(
              "space-y-1 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs tabular-nums"
            )
            .children(
              h.div
                .class("flex items-center justify-between")
                .children(
                  h.span.class("text-muted-foreground").children("Total"),
                  h.span
                    .class("font-semibold text-foreground")
                    .children(formatMoneyMicros(totalPriceMicros))
                ),
              h.div
                .class("flex items-center justify-between")
                .children(
                  h.span
                    .class("text-muted-foreground")
                    .children("Costo estimado de insumos"),
                  h.span
                    .class("text-muted-foreground")
                    .children(`−${formatMoneyMicros(estimatedCostMicros)}`)
                ),
              h.div
                .class(
                  "flex items-center justify-between border-t border-border pt-1.5"
                )
                .children(
                  h.span
                    .class("font-semibold text-foreground")
                    .children("Ganancia neta estimada"),
                  h.span
                    .class(
                      `text-sm font-bold ${
                        estimatedProfitMicros >= 0
                          ? "text-success"
                          : "text-danger"
                      }`
                    )
                    .children(
                      `${estimatedProfitMicros >= 0 ? "+" : ""}${formatMoneyMicros(estimatedProfitMicros)}`
                    )
                )
            ),

          !canSubmit && !model.busy && !hasStaleRefresh(model)
            ? h.p.class("text-xs text-muted-foreground").children(
                (() => {
                  const last = missingFields.at(-1) ?? "";
                  const formatted =
                    missingFields.length <= 1
                      ? last
                      : `${missingFields.slice(0, -1).join(", ")} y ${last}`;
                  return `Completá ${formatted} para guardar el encargo.`;
                })()
              )
            : null,

          renderModalErrorBanner(h, model),

          h.div.class("flex items-center gap-2 pt-1").children(
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ClosedCommissionModal(),
            })
              .class(`${ds.btn.secondary} min-h-11 flex-1 text-sm`)
              .children("Cancelar"),
            Button(h, {
              props: { disabled: !canSubmit },
              onPress: AppMessage.SubmittedCommission(),
            })
              .class(
                `${ds.btn.primaryBlock} min-h-11 flex-1 text-sm disabled:opacity-40`
              )
              .children(model.busy ? "Guardando..." : "Guardar encargo")
          )
        )
    );
}

export function renderExpenseModal(h: Html.H<AppMessage>, model: ViewModel) {
  const form = model.expenseForm;
  if (!form.open) return null;

  const amountOpt = toCostMicrosChecked(form.amount);
  const amountValid = Option.isSome(amountOpt) && amountOpt.value > 0;

  return h.div
    .attr("role", "dialog")
    .attr("aria-modal", "true")
    .attr("aria-label", "Registrar gasto extra")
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
                .children("Registrar gasto extra"),
              h.p
                .class("text-xs text-muted-foreground")
                .children(
                  "Bolsitas, tarjetas, envíos o comisiones que se restan de tu ganancia neta."
                )
            ),
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ClosedExpenseModal(),
            })
              .attr("aria-label", "Cerrar")
              .class(
                "min-h-9 min-w-9 rounded-full bg-muted text-sm font-semibold text-muted-foreground hover:text-foreground"
              )
              .children("×")
          ),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span
              .class("text-muted-foreground")
              .children(renderRequiredLabel(h, "Descripción")),
            Input(h, {
              props: { value: form.title, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedExpenseField({ field: "title", value }),
            })
              .attr("aria-label", "Descripción")
              .attr("aria-required", "true")
              .attr("maxlength", String(MAX_NAME_LEN))
              .attr("placeholder", "Ej: Bolsitas y tarjetas, envío moto...")
              .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
          ),

          h.div.class("grid grid-cols-2 gap-3").children(
            h.label.class("block space-y-1 text-xs font-medium").children(
              h.span
                .class("text-muted-foreground")
                .children(renderRequiredLabel(h, "Monto ($)")),
              Input(h, {
                props: { value: form.amount, disabled: model.busy },
                onUpdate: ({ value }) =>
                  AppMessage.UpdatedExpenseField({ field: "amount", value }),
              })
                .attr("aria-label", "Monto ($)")
                .attr("aria-required", "true")
                .attr("type", "number")
                .attr("step", "any")
                .attr("min", "0")
                .attr("placeholder", "Ej: 18000")
                .class(
                  `${ds.input.base} min-h-10 w-full px-3 text-sm font-semibold tabular-nums`
                )
            ),
            h.label.class("block space-y-1 text-xs font-medium").children(
              h.span.class("text-muted-foreground").children("Tipo"),
              h.select
                .attr("aria-label", "Tipo de gasto")
                .prop("value", form.category)
                .on("change", ({ value }) =>
                  AppMessage.UpdatedExpenseField({ field: "category", value })
                )
                .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
                .children(
                  ...EXPENSE_CATEGORIES.map((cat) =>
                    h.option
                      .key(`exp-cat-${cat}`)
                      .attr("value", cat)
                      .children(SHOP_EXPENSE_CATEGORY_LABELS[cat])
                  )
                )
            )
          ),

          h.label.class("block space-y-1 text-xs font-medium").children(
            h.span.class("text-muted-foreground").children("Nota (opcional)"),
            Input(h, {
              props: { value: form.notes, disabled: model.busy },
              onUpdate: ({ value }) =>
                AppMessage.UpdatedExpenseField({ field: "notes", value }),
            })
              .attr("maxlength", String(MAX_NOTES_LEN))
              .attr("placeholder", "Ej: Pago en efectivo, Correo Argentino...")
              .class(`${ds.input.base} min-h-10 w-full px-3 text-sm`)
          ),

          !model.busy &&
            !hasStaleRefresh(model) &&
            (form.title.trim().length === 0 || !amountValid)
            ? h.p
                .class("text-xs text-muted-foreground")
                .children(
                  "Completá la descripción y un monto mayor a 0 para guardar."
                )
            : null,

          renderModalErrorBanner(h, model),

          h.div.class("flex items-center gap-2 pt-1").children(
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ClosedExpenseModal(),
            })
              .class(`${ds.btn.secondary} min-h-11 flex-1 text-sm`)
              .children("Cancelar"),
            Button(h, {
              props: {
                disabled:
                  model.busy ||
                  hasStaleRefresh(model) ||
                  form.title.trim().length === 0 ||
                  !amountValid,
              },
              onPress: AppMessage.SubmittedExpense(),
            })
              .class(
                `${ds.btn.primaryBlock} min-h-11 flex-1 text-sm disabled:opacity-40`
              )
              .children(model.busy ? "Guardando..." : "Guardar gasto")
          )
        )
    );
}
