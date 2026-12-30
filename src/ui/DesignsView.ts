import { Button, Combobox, FileDrop, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";
import { Function, Option } from "effect";

import { toDesignSalesMap } from "../domain/sales.ts";
import {
  CUSTOM_DESIGN_CATEGORY_VALUE,
  DESIGN_CATEGORIES,
  MAX_CODE_LEN,
  MAX_DESIGN_PHOTOS,
  MAX_DESIGN_TYPE_LEN,
  MAX_NAME_LEN,
  MAX_NOTES_LEN,
  computeLineCostMicros,
  formatDesignCategoryLabel,
  formatMoneyMicros,
  formatQtyNumber,
  formatQtyWithUnit,
  formatUnitShort,
  type DesignWithRecipe,
  type Material,
} from "../domain/types.ts";
import { AppRoute } from "../routes.ts";
import {
  filterDesigns,
  formatDesignShelfLabel,
  getDesignCardPriceMicros,
  groupDesignsByCategory,
  type DesignShelf,
} from "./catalog.ts";
import { renderForecastPriceCell } from "./DashboardView.ts";
import { ds, renderSearchField } from "./designSystem.ts";
import {
  makeChevronDownIcon,
  makeChevronLeftIcon,
  makeChevronRightIcon,
  makeDesignsIcon,
  makeSearchIcon,
} from "./icons.ts";
import {
  AppMessage,
  DesignBrowseState,
  computeDraftRecipeCostMicros,
  effectiveDraftRecipeLines,
  filterRecipeMaterials,
  formatMaterialOptionLabel,
  type ViewModel,
  type RecipeDraftLine,
} from "./model.ts";
import { renderRequiredLabel, renderSelectOptions } from "./shared.ts";

const MAIN_DESIGN_CATEGORIES = DESIGN_CATEGORIES.filter((c) => c !== "other");

const buildTypeOptions = (customDesignTypes: ReadonlyArray<string>) => [
  ...MAIN_DESIGN_CATEGORIES.map((c) => ({
    value: c,
    label: formatDesignCategoryLabel(c),
  })),
  ...customDesignTypes.map((name) => ({
    value: name,
    label: name,
  })),
  { value: "other", label: formatDesignCategoryLabel("other") },
  {
    value: CUSTOM_DESIGN_CATEGORY_VALUE,
    label: "+ Agregar nuevo tipo...",
  },
];

const renderDesignFormPhotosSection = (
  h: Html.H<AppMessage>,
  model: ViewModel,
  isInlineDuplicate: boolean
) => {
  const f = model.designForm;
  const totalPhotoCount = f.photos.length;
  const canAddMorePhotos = totalPhotoCount < MAX_DESIGN_PHOTOS;
  let triggerLabel = "Agregar más fotos";
  if (f.preparingPhotos) {
    triggerLabel = "Preparando fotos...";
  } else if (!canAddMorePhotos) {
    triggerLabel = "Máximo de fotos alcanzado";
  } else if (totalPhotoCount === 0) {
    triggerLabel = "Sacar o elegir fotos";
  }

  return h.div.class("space-y-2.5").children(
    h.div
      .class("flex items-center justify-between text-xs font-medium")
      .children(
        h.span.children("Fotos (opcional)"),
        h.span
          .class("text-muted-foreground tabular-nums")
          .children(`${totalPhotoCount}/${MAX_DESIGN_PHOTOS}`)
      ),
    FileDrop(h, {
      key: isInlineDuplicate
        ? `dup-design-photos-${f.anchorDesignId ?? "copy"}`
        : "new-design-photos",
      props: {
        accept: ["image/*"],
        multiple: true,
        disabled: model.busy || f.preparingPhotos || !canAddMorePhotos,
      },
      onEmit: {
        Picked: ({ files }) =>
          files.length > 0
            ? AppMessage.PickedDesignPhotos({ files: [...files] })
            : undefined,
        Rejected: ({ reason }) => AppMessage.RejectedDesignPhotos({ reason }),
      },
      view: (drop) =>
        drop
          .root(
            h.div.class(
              "flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-border bg-muted/40 p-4 text-center"
            )
          )
          .children(
            drop
              .trigger(
                h.button.class(
                  "min-h-11 rounded-xl bg-accent px-4 py-2 text-sm font-semibold hover:opacity-90 disabled:opacity-50"
                )
              )
              .children(triggerLabel),
            h.p
              .class("text-xs text-muted-foreground")
              .children(
                `Podés elegir varias fotos juntas o de a una (hasta ${MAX_DESIGN_PHOTOS}, en JPG, PNG o WebP).`
              )
          ),
    }),
    totalPhotoCount > 0
      ? h.div.class("grid grid-cols-3 gap-2.5 sm:grid-cols-4").children(
          ...f.photos.map((photo, index) =>
            h.div
              .key(photo.id)
              .class(
                "relative aspect-square overflow-hidden rounded-xl border border-border bg-muted"
              )
              .children(
                h.img
                  .attr("src", photo.dataUrl)
                  .attr("alt", photo.fileName || `Foto ${index + 1}`)
                  .class("h-full w-full object-cover"),
                Button(h, {
                  props: {
                    disabled: model.busy || f.preparingPhotos,
                  },
                  onPress: AppMessage.RemovedDraftDesignPhoto({
                    photoId: photo.id,
                  }),
                })
                  .attr("aria-label", `Quitar foto ${index + 1}`)
                  .class(
                    "absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-background/90 text-xs font-bold text-foreground shadow-sm hover:bg-background"
                  )
                  .children("×")
              )
          )
        )
      : null
  );
};

interface RecipeDraftEditorOptions {
  readonly comboboxKey: string;
  readonly lines: ReadonlyArray<RecipeDraftLine>;
  readonly addMaterialId: string;
  readonly addMaterialQuery: string;
  readonly addMaterialOpen: boolean;
  readonly addQty: string;
  readonly busy: boolean;
  readonly materialsById: ReadonlyMap<string, Material>;
  readonly allMaterials: ReadonlyArray<Material>;
  readonly containerClass: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly showSaveButton: boolean;
  readonly onTogglePicker: (open: boolean) => AppMessage;
  readonly onPickMaterial: (materialId: Option.Option<string>) => AppMessage;
  readonly onUpdateQuery: (
    query: string,
    clearSelection: boolean
  ) => AppMessage;
  readonly onUpdateAddQty: (value: string) => AppMessage;
  readonly onAddLine: () => AppMessage;
  readonly onUpdateLineQty: (materialId: string, value: string) => AppMessage;
  readonly onRemoveLine: (materialId: string) => AppMessage;
}

const renderRecipeLinesEditor = (
  h: Html.H<AppMessage>,
  options: RecipeDraftEditorOptions
) => {
  const draftCostMicros = computeDraftRecipeCostMicros(
    effectiveDraftRecipeLines(
      options.lines,
      options.addMaterialId,
      options.addQty
    ),
    options.materialsById
  );

  return h.div.class(options.containerClass).children(
    h.div
      .class("flex items-start justify-between gap-2")
      .children(
        h.div
          .class("space-y-0.5")
          .children(
            h.p.class("text-sm font-semibold").children(options.title),
            options.subtitle
              ? h.p
                  .class("text-[11px] text-muted-foreground")
                  .children(options.subtitle)
              : null
          ),
        h.p
          .class("shrink-0 text-sm font-semibold tabular-nums")
          .children(`Costo: ${formatMoneyMicros(draftCostMicros)}`)
      ),
    ...options.lines.map((line) => {
      const mat = options.materialsById.get(line.materialId);
      return h.div
        .key(line.materialId)
        .class(
          "flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2"
        )
        .children(
          h.span
            .class("min-w-0 flex-1 truncate text-sm font-medium")
            .children(
              mat
                ? `${mat.name} (${formatUnitShort(mat.unit)})`
                : line.materialId
            ),
          Input(h, {
            props: { value: line.qty, disabled: options.busy },
            onUpdate: ({ value }) =>
              options.onUpdateLineQty(line.materialId, value),
          })
            .attr("aria-label", mat ? `Cantidad de ${mat.name}` : "Cantidad")
            .attr("aria-required", "true")
            .attr("type", "number")
            .attr("step", "any")
            .class(
              "min-h-10 w-20 rounded-lg border border-border bg-background px-2 text-center text-base tabular-nums"
            ),
          Button(h, {
            props: { disabled: options.busy },
            onPress: options.onRemoveLine(line.materialId),
          })
            .class(
              "min-h-10 rounded-lg border border-border px-2.5 text-xs text-danger hover:bg-muted"
            )
            .children("Quitar")
        );
    }),

    options.allMaterials.length === 0
      ? h.div
          .class(
            "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border bg-surface p-3"
          )
          .children(
            h.span
              .class("text-muted-foreground")
              .children("Primero cargá tus insumos para poder elegirlos acá."),
            h.a
              .attr("href", AppRoute.Materials.href())
              .class("font-semibold text-primary underline underline-offset-2")
              .children("Ir a Insumos →")
          )
      : (() => {
          const recipeLineIds = new Set(
            options.lines.map((line) => line.materialId)
          );
          const allItems = options.allMaterials.map((m) => ({
            value: m.id,
            label: formatMaterialOptionLabel(m),
          }));
          const selectedAddMat =
            options.materialsById.get(options.addMaterialId) ?? null;
          const filteredItems = filterRecipeMaterials(
            options.allMaterials,
            options.addMaterialQuery
          ).map((m) => ({
            value: m.id,
            label: formatMaterialOptionLabel(m),
          }));
          return h.div.class("flex flex-wrap items-end gap-2").children(
            h.div.class("min-w-44 flex-1 space-y-1").children(
              h.span
                .class("block text-[11px] font-medium text-muted-foreground")
                .children("Insumo"),
              Combobox(h, {
                key: options.comboboxKey,
                props: {
                  open: options.addMaterialOpen,
                  value:
                    options.addMaterialId === "" ? null : options.addMaterialId,
                  inputValue: options.addMaterialQuery,
                  items: allItems,
                  filteredItems,
                  autoHighlight: true,
                  openOnInputClick: true,
                  disabled: options.busy,
                  side: "bottom",
                  align: "start",
                  sideOffset: 6,
                  collisionAvoidance: {
                    side: "flip",
                    align: "shift",
                  },
                  collisionPadding: 12,
                  placeholder: "Buscá un insumo...",
                  dismissLabel: "Cerrar lista de insumos",
                },
                onEmit: {
                  RequestedOpen: () => options.onTogglePicker(true),
                  RequestedClose: () => options.onTogglePicker(false),
                  Picked: ({ value }) =>
                    options.onPickMaterial(
                      typeof value === "string" && value.length > 0
                        ? Option.some(value)
                        : Option.none()
                    ),
                  RequestedInputValue: ({ inputValue, reason }) =>
                    options.onUpdateQuery(
                      inputValue,
                      reason === "input-change" ||
                        reason === "input-clear" ||
                        reason === "clear-press"
                    ),
                  Highlighted: Function.constUndefined,
                  Settled: Function.constUndefined,
                },
                view: (combobox) =>
                  h.div.class("min-w-44 flex-1").children(
                    combobox
                      .inputGroup(
                        h.div.class(
                          "flex min-h-10 w-full items-center gap-1.5 rounded-xl border border-border bg-surface pl-2.5 pr-1 text-foreground transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 data-[popup-open]:border-primary"
                        )
                      )
                      .children(
                        makeSearchIcon(
                          h,
                          "h-4 w-4 shrink-0 text-muted-foreground"
                        ),
                        combobox.input(
                          h.input
                            .attr("aria-label", "Insumo para agregar")
                            .class(
                              "min-h-10 min-w-0 flex-1 bg-transparent py-1.5 text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
                            )
                        ),
                        options.addMaterialQuery.length > 0 ||
                          options.addMaterialId.length > 0
                          ? combobox
                              .clear({
                                element: h.button
                                  .attr("aria-label", "Limpiar insumo")
                                  .class(
                                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                                  ),
                                keepMounted: true,
                              })
                              ?.children("×")
                          : null,
                        combobox
                          .trigger(
                            h.button
                              .attr("aria-label", "Abrir lista de insumos")
                              .class(
                                "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                              )
                          )
                          .children(
                            combobox
                              .icon(
                                h.span.class(
                                  "inline-flex transition-transform data-[popup-open]:rotate-180"
                                )
                              )
                              .children(makeChevronDownIcon(h, "h-4 w-4"))
                          )
                      ),
                    combobox
                      .positioner(
                        h.div.class(
                          "z-50 m-0 w-[min(calc(100vw-3rem),max(var(--anchor-width),22rem))] overflow-visible border-0 bg-transparent p-0"
                        )
                      )
                      .children(
                        combobox
                          .popup(
                            h.div.class(
                              "overflow-hidden rounded-xl border border-border bg-surface text-foreground shadow-lg"
                            )
                          )
                          .children(
                            combobox
                              .empty(
                                h.div.class(
                                  "px-3 py-3 text-xs text-muted-foreground empty:hidden"
                                )
                              )
                              .children(
                                "No encontramos insumos con ese texto."
                              ),
                            combobox
                              .list(
                                h.div.class(
                                  "max-h-[min(15rem,calc(var(--available-height,15rem)-0.5rem))] divide-y divide-border/60 overflow-y-auto overscroll-contain"
                                )
                              )
                              .children(
                                ...combobox.items.map(({ value }) => {
                                  const mat = options.materialsById.get(value);
                                  if (!mat) return null;
                                  const supplier = mat.supplierName.trim();
                                  const code = mat.supplierCode.trim();
                                  const metaLine = [
                                    formatUnitShort(mat.unit),
                                    supplier,
                                    code.length > 0 ? `#${code}` : "",
                                    `Stock: ${formatQtyNumber(mat.stockQtyMillis)}`,
                                  ]
                                    .filter((part) => part.length > 0)
                                    .join(" · ");
                                  const alreadyInRecipe = recipeLineIds.has(
                                    mat.id
                                  );
                                  return combobox
                                    .item({
                                      element: h.div.class(
                                        "flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors data-[highlighted]:bg-accent/70 data-[selected]:bg-accent/50"
                                      ),
                                      value,
                                    })
                                    .children(
                                      h.div
                                        .class("min-w-0 flex-1")
                                        .children(
                                          h.p
                                            .class(
                                              "truncate text-sm font-medium text-foreground"
                                            )
                                            .children(mat.name),
                                          h.p
                                            .class(
                                              "truncate text-[11px] text-muted-foreground tabular-nums"
                                            )
                                            .children(metaLine)
                                        ),
                                      h.div
                                        .class(
                                          "flex shrink-0 items-center gap-1.5"
                                        )
                                        .children(
                                          alreadyInRecipe
                                            ? h.span
                                                .class(
                                                  "rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
                                                )
                                                .children("Agregado")
                                            : null,
                                          combobox
                                            .itemIndicator({
                                              element: h.span.class(
                                                "text-xs font-semibold text-primary"
                                              ),
                                              value,
                                            })
                                            ?.children("✓")
                                        )
                                    );
                                })
                              )
                          )
                      )
                  ),
              })
            ),
            h.label.class("block space-y-1").children(
              h.span
                .class("block text-[11px] font-medium text-muted-foreground")
                .children(
                  options.addMaterialId.trim().length > 0
                    ? renderRequiredLabel(h, "Cantidad")
                    : "Cantidad"
                ),
              h.div.class("flex items-center gap-1.5").children(
                Input(h, {
                  props: {
                    value: options.addQty,
                    disabled: options.busy,
                  },
                  onUpdate: ({ value }) => options.onUpdateAddQty(value),
                })
                  .attr("aria-label", "Cantidad de insumo")
                  .attr(
                    "aria-required",
                    options.addMaterialId.trim().length > 0 ? "true" : "false"
                  )
                  .attr("type", "number")
                  .attr("step", "any")
                  .attr("min", "0")
                  .attr("placeholder", "Ej: 1")
                  .class(
                    "min-h-10 w-24 rounded-xl border border-border bg-surface px-2 text-center text-base tabular-nums"
                  ),
                selectedAddMat
                  ? h.span
                      .class("text-[11px] font-medium text-muted-foreground")
                      .children(formatUnitShort(selectedAddMat.unit))
                  : null
              )
            ),
            Button(h, {
              props: { disabled: options.busy },
              onPress: options.onAddLine(),
            })
              .class(
                "min-h-10 rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold hover:bg-muted"
              )
              .children("+ Agregar")
          );
        })(),

    options.showSaveButton
      ? h.div.class("flex justify-end").children(
          Button(h, {
            props: { disabled: options.busy, focusableWhenDisabled: true },
            onPress: AppMessage.SubmittedRecipe(),
          })
            .class(
              "min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            )
            .children("Guardar materiales")
        )
      : null
  );
};

const renderDesignFormPricesSection = (
  h: Html.H<AppMessage>,
  model: ViewModel,
  fieldBg: string,
  draftRecipeCostMicros: number,
  hasEffectiveRecipeLines: boolean
) => {
  const f = model.designForm;
  return h.div.class("space-y-2").children(
    h.p.class("text-xs font-medium").children("Precios (en pesos $)"),
    h.div.class("grid gap-3 sm:grid-cols-3").children(
      h.div
        .class(
          "flex flex-col justify-center rounded-xl border border-border bg-muted/50 px-3.5 py-2.5"
        )
        .children(
          h.span
            .class("text-xs font-medium text-muted-foreground")
            .children("Costo (por insumos)"),
          h.span
            .class("text-base font-semibold tabular-nums")
            .children(formatMoneyMicros(draftRecipeCostMicros)),
          h.span
            .class("text-[11px] text-muted-foreground")
            .children(
              hasEffectiveRecipeLines
                ? "Calculado según los insumos cargados."
                : "Se calcula solo al cargar los insumos."
            )
        ),
      h.label.class("block space-y-1 text-xs font-medium").children(
        h.span.children("Venta a local ($, opcional)"),
        Input(h, {
          props: { value: f.wholesalePrice, disabled: model.busy },
          onUpdate: ({ value }) =>
            AppMessage.UpdatedNewDesignField({
              field: "wholesalePrice",
              value,
            }),
        })
          .attr("type", "number")
          .attr("step", "any")
          .attr("min", "0")
          .attr("placeholder", "Ej: 18000")
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base tabular-nums`
          )
      ),
      h.label.class("block space-y-1 text-xs font-medium").children(
        h.span.children("Venta directa ($, opcional)"),
        Input(h, {
          props: { value: f.retailPrice, disabled: model.busy },
          onUpdate: ({ value }) =>
            AppMessage.UpdatedNewDesignField({
              field: "retailPrice",
              value,
            }),
        })
          .attr("type", "number")
          .attr("step", "any")
          .attr("min", "0")
          .attr("placeholder", "Ej: 28000")
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base tabular-nums`
          )
      )
    )
  );
};

const renderNewDesignForm = (
  h: Html.H<AppMessage>,
  model: ViewModel,
  isInlineDuplicate: boolean,
  materialsById: ReadonlyMap<string, Material>,
  allMaterials: ReadonlyArray<Material>
) => {
  const f = model.designForm;
  if (!f.open) return null;

  const typeOptions = buildTypeOptions(model.workspace.customDesignTypes);
  const fieldBg = isInlineDuplicate ? "bg-surface" : "bg-background";
  const containerClass = isInlineDuplicate
    ? "space-y-4 rounded-xl border border-border bg-muted/40 p-3.5"
    : "space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-xs sm:p-5";
  const effectiveRecipeLines = effectiveDraftRecipeLines(
    f.recipeLines,
    f.addMaterialId,
    f.addQty
  );
  const draftRecipeCostMicros = computeDraftRecipeCostMicros(
    effectiveRecipeLines,
    materialsById
  );

  return h.section.class(containerClass).children(
    h.div.children(
      h.h2
        .class(
          isInlineDuplicate
            ? "text-sm font-semibold"
            : "text-base font-semibold"
        )
        .children(isInlineDuplicate ? "Duplicar modelo" : "Nuevo modelo"),
      isInlineDuplicate
        ? h.p
            .class("text-xs text-muted-foreground")
            .children(
              "Cambiá el detalle que necesites y guardalo como modelo nuevo."
            )
        : null
    ),
    h.div.class("grid gap-3.5 sm:grid-cols-2").children(
      h.label
        .class("block space-y-1 text-xs font-medium sm:col-span-2")
        .children(
          renderRequiredLabel(h, "Nombre del modelo"),
          Input(h, {
            props: { value: f.name, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewDesignField({ field: "name", value }),
          })
            .attr("aria-label", "Nombre del modelo")
            .attr("aria-required", "true")
            .attr("maxlength", String(MAX_NAME_LEN))
            .attr("placeholder", "Ej: Collar Perla Clásico")
            .class(
              `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base`
            )
        ),
      h.div.class("space-y-1.5 text-xs font-medium").children(
        h.label.class("block space-y-1").children(
          renderRequiredLabel(h, "Tipo"),
          h.select
            .attr("aria-label", "Tipo")
            .attr("aria-required", "true")
            .prop("value", f.category)
            .on("change", ({ value }) =>
              AppMessage.UpdatedNewDesignField({ field: "category", value })
            )
            .class(
              `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base`
            )
            .children(...renderSelectOptions(h, typeOptions, f.category))
        ),
        f.category === CUSTOM_DESIGN_CATEGORY_VALUE
          ? h.div.class("space-y-1 pt-0.5").children(
              h.span
                .class("block text-xs font-medium text-foreground")
                .children(renderRequiredLabel(h, "Nombre del nuevo tipo")),
              h.div.class("flex items-center gap-2").children(
                Input(h, {
                  props: {
                    value: f.customCategory,
                    disabled: model.busy || f.savingCustomType,
                  },
                  onUpdate: ({ value }) =>
                    AppMessage.UpdatedNewDesignField({
                      field: "customCategory",
                      value,
                    }),
                })
                  .attr("aria-label", "Nombre del nuevo tipo")
                  .attr("aria-required", "true")
                  .attr("maxlength", String(MAX_DESIGN_TYPE_LEN))
                  .attr("placeholder", "Ej: Choker, Llavero, Strap")
                  .class(
                    "min-h-11 min-w-0 flex-1 rounded-xl border border-border bg-background px-3.5 text-base"
                  ),
                Button(h, {
                  props: {
                    disabled: model.busy || f.savingCustomType,
                    focusableWhenDisabled: true,
                  },
                  onPress: AppMessage.SubmittedNewDesignType(),
                })
                  .class(
                    "min-h-11 shrink-0 rounded-xl bg-accent px-4 text-sm font-semibold hover:opacity-90"
                  )
                  .children(f.savingCustomType ? "Guardando..." : "Agregar")
              ),
              h.p
                .class("text-xs font-normal text-muted-foreground")
                .children("Queda guardado en la lista para futuros modelos.")
            )
          : null
      ),
      h.label.class("block space-y-1 text-xs font-medium").children(
        h.span.children("Tu código (opcional)"),
        Input(h, {
          props: { value: f.sku, disabled: model.busy },
          onUpdate: ({ value }) =>
            AppMessage.UpdatedNewDesignField({ field: "sku", value }),
        })
          .attr("maxlength", String(MAX_CODE_LEN))
          .attr("placeholder", "Ej: COL-PRL-01")
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base`
          )
      )
    ),

    renderRecipeLinesEditor(h, {
      comboboxKey: isInlineDuplicate
        ? `dup-design-material-picker-${f.anchorDesignId ?? "copy"}`
        : "new-design-material-picker",
      lines: f.recipeLines,
      addMaterialId: f.addMaterialId,
      addMaterialQuery: f.addMaterialQuery,
      addMaterialOpen: f.addMaterialOpen,
      addQty: f.addQty,
      busy: model.busy,
      materialsById,
      allMaterials,
      containerClass: isInlineDuplicate
        ? "space-y-3 rounded-xl border border-border bg-surface p-3.5 text-xs"
        : "space-y-3 rounded-xl border border-border bg-muted/40 p-3.5 text-xs",
      title: "Qué lleva 1 pieza",
      subtitle: isInlineDuplicate
        ? "Podés ajustar, quitar o sumar insumos antes de guardar."
        : "Opcional: cargá los insumos ahora para calcular el costo en el momento.",
      showSaveButton: false,
      onTogglePicker: (open) =>
        AppMessage.ToggledNewDesignMaterialPicker({ open }),
      onPickMaterial: (materialId) =>
        AppMessage.PickedNewDesignMaterial({ materialId }),
      onUpdateQuery: (query, clearSelection) =>
        AppMessage.UpdatedNewDesignMaterialQuery({ query, clearSelection }),
      onUpdateAddQty: (value) =>
        AppMessage.UpdatedNewDesignRecipeAddQty({ value }),
      onAddLine: () => AppMessage.AddedNewDesignRecipeLine(),
      onUpdateLineQty: (materialId, value) =>
        AppMessage.UpdatedNewDesignRecipeLineQty({ materialId, value }),
      onRemoveLine: (materialId) =>
        AppMessage.RemovedNewDesignRecipeLine({ materialId }),
    }),

    renderDesignFormPricesSection(
      h,
      model,
      fieldBg,
      draftRecipeCostMicros,
      effectiveRecipeLines.length > 0
    ),

    renderDesignFormPhotosSection(h, model, isInlineDuplicate),

    h.label.class("block space-y-1 text-xs font-medium").children(
      h.span.children("Notas (opcional)"),
      h.textarea
        .attr("rows", "3")
        .attr("maxlength", String(MAX_NOTES_LEN))
        .attr(
          "placeholder",
          "Ej: Medidas, terminaciones, variantes o formas de uso..."
        )
        .prop("disabled", model.busy)
        .value(f.notes)
        .on("input", ({ value }) =>
          AppMessage.UpdatedNewDesignField({ field: "notes", value })
        )
        .class(
          `min-h-24 w-full rounded-xl border border-border ${fieldBg} px-3.5 py-2.5 text-base`
        )
    ),

    h.div.class("flex items-center justify-end gap-2").children(
      Button(h, {
        props: { disabled: model.busy },
        onPress:
          isInlineDuplicate && f.anchorDesignId
            ? AppMessage.DuplicatedDesign({ designId: f.anchorDesignId })
            : AppMessage.ToggledNewDesignForm(),
      })
        .class(
          "min-h-11 rounded-xl border border-border bg-surface px-4 text-sm font-semibold hover:bg-muted"
        )
        .children("Cancelar"),
      Button(h, {
        props: {
          disabled: model.busy || f.preparingPhotos || f.savingCustomType,
          focusableWhenDisabled: true,
        },
        onPress: AppMessage.SubmittedNewDesign(),
      })
        .class(
          "min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
        )
        .children(isInlineDuplicate ? "Guardar copia" : "Guardar modelo")
    )
  );
};

const renderDeletePhotoConfirmBar = (
  h: Html.H<AppMessage>,
  designId: string,
  photos: DesignWithRecipe["photos"],
  confirming: ViewModel["confirmingDeleteDesignPhoto"],
  busy: boolean
) => {
  if (!confirming || confirming.designId !== designId) return null;
  const targetIndex = photos.findIndex((p) => p.id === confirming.photoId);
  if (targetIndex === -1) return null;
  const promptText =
    photos.length > 1
      ? `¿Seguro que querés eliminar la foto ${targetIndex + 1} de ${photos.length}?`
      : "¿Seguro que querés eliminar la foto 1?";
  return h.div
    .class(
      "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs"
    )
    .children(
      h.p.class("font-medium text-danger").children(promptText),
      h.div.class("flex items-center gap-2").children(
        Button(h, {
          props: { disabled: busy },
          onPress: AppMessage.DismissedConfirmDeleteDesignPhoto(),
        })
          .class(
            "min-h-9 rounded-lg border border-border bg-surface px-3 font-semibold text-foreground hover:bg-muted"
          )
          .children("Mantener foto"),
        Button(h, {
          props: { disabled: busy },
          onPress: AppMessage.RequestedDeleteDesignPhoto({
            designId: confirming.designId,
            photoId: confirming.photoId,
          }),
        })
          .class(
            "min-h-9 rounded-lg bg-danger px-3.5 font-semibold text-white hover:opacity-95"
          )
          .children("Sí, eliminar foto")
      )
    );
};

const renderDesignCard = (
  h: Html.H<AppMessage>,
  entry: DesignWithRecipe,
  materialsById: ReadonlyMap<string, Material>,
  allMaterials: ReadonlyArray<Material>,
  model: ViewModel
) => {
  const isEditingRecipe = model.recipeEditor.designId === entry.design.id;
  const isEditingDetails = model.designEditForm.designId === entry.design.id;
  const isDuplicating =
    model.designForm.open &&
    model.designForm.anchorDesignId === entry.design.id;

  const forecast = model.workspace.forecasts.find(
    (row) => row.designId === entry.design.id
  );
  const catLabel = formatDesignCategoryLabel(entry.design.category);
  const canAddCardPhotos = entry.photos.length < MAX_DESIGN_PHOTOS;
  const editTypeOptions = buildTypeOptions(model.workspace.customDesignTypes);

  return h.article
    .key(entry.design.id)
    .class(
      "space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-xs"
    )
    .children(
      h.div
        .class("flex items-start justify-between gap-3")
        .children(
          h.div
            .class("min-w-0")
            .children(
              h.h3.class("text-base font-semibold").children(entry.design.name),
              h.p
                .class("text-xs text-muted-foreground")
                .children(
                  entry.design.sku
                    ? `${catLabel} · ${entry.design.sku}`
                    : catLabel
                )
            ),
          h.span
            .class(
              "shrink-0 rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground tabular-nums"
            )
            .children(`Podés armar ${entry.canBuild}`)
        ),

      h.div
        .class(
          "grid grid-cols-3 gap-2 rounded-xl bg-muted/60 px-3 py-2.5 text-xs tabular-nums"
        )
        .children(
          h.div.children(
            h.span.class("block text-muted-foreground").children("Costo"),
            h.span
              .class("text-sm font-semibold")
              .children(formatMoneyMicros(entry.unitCostMicros))
          ),
          renderForecastPriceCell(
            h,
            "Venta a local",
            entry.design.wholesalePriceMicros,
            forecast?.wholesaleMarginPct ?? null
          ),
          renderForecastPriceCell(
            h,
            "Venta directa",
            entry.design.retailPriceMicros,
            forecast?.grossMarginPct ?? null
          )
        ),
      (() => {
        const soldTotals = toDesignSalesMap(
          model.workspace.salesDesignTotals
        ).get(entry.design.id);
        const soldQty = soldTotals?.soldQty ?? 0;
        const soldRev = soldTotals?.soldRevenueMicros ?? 0;
        return h.div
          .class(
            "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/70 px-3.5 py-2.5 text-xs tabular-nums"
          )
          .children(
            h.div
              .class("flex flex-wrap items-center gap-2")
              .children(
                h.span
                  .class(
                    entry.design.finishedStockQty > 0
                      ? ds.badge.success
                      : ds.badge.neutral
                  )
                  .children(`${entry.design.finishedStockQty} en taller`),
                h.span
                  .class("font-medium text-muted-foreground")
                  .children(
                    soldQty > 0
                      ? `${soldQty} ${soldQty === 1 ? "vendida" : "vendidas"} (${formatMoneyMicros(soldRev)})`
                      : "Sin ventas todavía"
                  )
              ),
            h.div.class("flex items-center gap-1.5").children(
              Button(h, {
                props: { disabled: model.busy },
                onPress: AppMessage.OpenedFinishedStockAdjustModal({
                  designId: entry.design.id,
                }),
              })
                .class(`${ds.btn.secondary} min-h-8 px-2.5 text-xs`)
                .children("Ajustar stock"),
              Button(h, {
                props: {
                  disabled: model.busy || entry.design.finishedStockQty <= 0,
                },
                onPress: AppMessage.OpenedSellModal({
                  designId: entry.design.id,
                }),
              })
                .class(
                  `${ds.btn.primaryPill} min-h-8 px-3 text-xs disabled:opacity-40`
                )
                .children("Vender")
            )
          );
      })(),

      entry.photos.length > 0
        ? h.div.class("flex gap-2.5 overflow-x-auto pb-1").children(
            ...entry.photos.map((photo, index) => {
              const isConfirmingPhoto =
                model.confirmingDeleteDesignPhoto?.designId ===
                  entry.design.id &&
                model.confirmingDeleteDesignPhoto.photoId === photo.id;
              return h.div
                .key(photo.id)
                .class(
                  `relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border bg-muted ${
                    isConfirmingPhoto
                      ? "border-danger ring-2 ring-danger/40"
                      : "border-border"
                  }`
                )
                .children(
                  h.img
                    .attr("src", photo.url)
                    .attr("alt", `${entry.design.name} — foto ${index + 1}`)
                    .class("h-full w-full object-cover"),
                  Button(h, {
                    props: { disabled: model.busy },
                    onPress: AppMessage.RequestedConfirmDeleteDesignPhoto({
                      designId: entry.design.id,
                      photoId: photo.id,
                    }),
                  })
                    .attr(
                      "aria-label",
                      `Eliminar foto ${index + 1} de ${entry.design.name}`
                    )
                    .attr("aria-pressed", isConfirmingPhoto ? "true" : "false")
                    .class(
                      `absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold shadow-sm ${
                        isConfirmingPhoto
                          ? "bg-danger text-white"
                          : "bg-background/90 text-foreground hover:bg-background"
                      }`
                    )
                    .children("×")
                );
            })
          )
        : null,

      renderDeletePhotoConfirmBar(
        h,
        entry.design.id,
        entry.photos,
        model.confirmingDeleteDesignPhoto,
        model.busy
      ),

      entry.design.notes.trim().length > 0
        ? h.div
            .class(
              "rounded-xl border border-border/70 bg-background/70 px-3.5 py-2.5 text-xs"
            )
            .children(
              h.p
                .class("mb-0.5 font-semibold text-muted-foreground")
                .children("Notas"),
              h.p
                .class("whitespace-pre-wrap text-foreground")
                .children(entry.design.notes)
            )
        : null,

      entry.recipe.length === 0
        ? h.p
            .class("text-xs text-muted-foreground")
            .children("Todavía no cargaste los materiales de este modelo.")
        : h.ul
            .class("space-y-1.5 rounded-xl bg-muted/50 px-3.5 py-2.5 text-xs")
            .children(
              ...entry.recipe.map((line) => {
                const mat = materialsById.get(line.materialId);
                const lineCost = mat
                  ? computeLineCostMicros(
                      line.qtyPerUnitMillis,
                      mat.currentUnitCostMicros
                    )
                  : 0;
                return h.li
                  .class("flex items-center justify-between gap-2 tabular-nums")
                  .children(
                    mat
                      ? Button(h, {
                          props: { disabled: model.busy },
                          onPress: AppMessage.OpenedSupplies({
                            view: "material",
                            materialId: mat.id,
                          }),
                        })
                          .class(`${ds.btn.link} min-h-11 flex-wrap text-left`)
                          .children(
                            `${formatQtyWithUnit(
                              line.qtyPerUnitMillis,
                              mat.unit
                            )} · ${mat.name} ›`,
                            mat.stockQtyMillis < line.qtyPerUnitMillis
                              ? h.span
                                  .class(ds.badge.low)
                                  .children(
                                    `Falta ${formatQtyWithUnit(
                                      line.qtyPerUnitMillis -
                                        mat.stockQtyMillis,
                                      mat.unit
                                    )}`
                                  )
                              : null
                          )
                      : h.span.children("Insumo borrado"),
                    h.span
                      .class("font-medium text-muted-foreground")
                      .children(formatMoneyMicros(lineCost))
                  );
              })
            ),

      h.div.class("flex flex-wrap items-center gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: isEditingRecipe
            ? AppMessage.ClosedRecipeEditor()
            : AppMessage.OpenedRecipeEditor({ designId: entry.design.id }),
        })
          .class(ds.btn.soft)
          .children(
            (() => {
              if (isEditingRecipe) return "Cerrar materiales";
              return entry.recipe.length === 0
                ? "Cargar materiales"
                : "Editar materiales";
            })()
          ),
        Button(h, {
          props: { disabled: model.busy },
          onPress: isEditingDetails
            ? AppMessage.ClosedDesignEditor()
            : AppMessage.OpenedDesignEditor({ designId: entry.design.id }),
        })
          .class(ds.btn.secondary)
          .children(isEditingDetails ? "Cerrar edición" : "Editar modelo"),
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.DuplicatedDesign({ designId: entry.design.id }),
        })
          .class(ds.btn.secondary)
          .children(isDuplicating ? "Cancelar copia" : "Duplicar"),
        canAddCardPhotos
          ? FileDrop(h, {
              key: `design-photos-${entry.design.id}`,
              props: {
                accept: ["image/*"],
                multiple: true,
                disabled: model.busy,
              },
              onEmit: {
                Picked: ({ files }) =>
                  files.length > 0
                    ? AppMessage.PickedExistingDesignPhotos({
                        designId: entry.design.id,
                        files: [...files],
                      })
                    : undefined,
                Rejected: ({ reason }) =>
                  AppMessage.RejectedDesignPhotos({ reason }),
              },
              view: (drop) =>
                drop
                  .root(h.div.class("inline-block"))
                  .children(
                    drop
                      .trigger(
                        h.button.class(
                          "min-h-10 rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold hover:bg-muted disabled:opacity-50"
                        )
                      )
                      .children("+ Fotos")
                  ),
            })
          : null
      ),

      isDuplicating
        ? renderNewDesignForm(h, model, true, materialsById, allMaterials)
        : null,

      isEditingDetails
        ? h.div
            .class(
              "space-y-3.5 rounded-xl border border-border bg-muted/40 p-3.5 text-xs"
            )
            .children(
              h.p.class("text-sm font-semibold").children("Editar modelo"),
              h.div.class("grid gap-3 sm:grid-cols-2").children(
                h.label
                  .class("block space-y-1 font-medium sm:col-span-2")
                  .children(
                    renderRequiredLabel(h, "Nombre del modelo"),
                    Input(h, {
                      props: {
                        value: model.designEditForm.name,
                        disabled: model.busy,
                      },
                      onUpdate: ({ value }) =>
                        AppMessage.UpdatedEditDesignField({
                          field: "name",
                          value,
                        }),
                    })
                      .attr("aria-label", "Nombre del modelo")
                      .attr("aria-required", "true")
                      .attr("maxlength", String(MAX_NAME_LEN))
                      .class(
                        "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
                      )
                  ),
                h.div.class("space-y-1.5 font-medium").children(
                  h.label.class("block space-y-1").children(
                    renderRequiredLabel(h, "Tipo"),
                    h.select
                      .attr("aria-label", "Tipo")
                      .attr("aria-required", "true")
                      .prop("value", model.designEditForm.category)
                      .on("change", ({ value }) =>
                        AppMessage.UpdatedEditDesignField({
                          field: "category",
                          value,
                        })
                      )
                      .class(
                        "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
                      )
                      .children(
                        ...renderSelectOptions(
                          h,
                          editTypeOptions,
                          model.designEditForm.category
                        )
                      )
                  ),
                  model.designEditForm.category === CUSTOM_DESIGN_CATEGORY_VALUE
                    ? h.div.class("space-y-1").children(
                        h.span
                          .class("block text-xs font-medium text-foreground")
                          .children(
                            renderRequiredLabel(h, "Nombre del nuevo tipo")
                          ),
                        Input(h, {
                          props: {
                            value: model.designEditForm.customCategory,
                            disabled: model.busy,
                          },
                          onUpdate: ({ value }) =>
                            AppMessage.UpdatedEditDesignField({
                              field: "customCategory",
                              value,
                            }),
                        })
                          .attr("aria-label", "Nombre del nuevo tipo")
                          .attr("aria-required", "true")
                          .attr("maxlength", String(MAX_DESIGN_TYPE_LEN))
                          .attr("placeholder", "Ej: Choker, Llavero, Strap")
                          .class(
                            "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
                          )
                      )
                    : null
                ),
                h.label.class("block space-y-1 font-medium").children(
                  h.span.children("Tu código (opcional)"),
                  Input(h, {
                    props: {
                      value: model.designEditForm.sku,
                      disabled: model.busy,
                    },
                    onUpdate: ({ value }) =>
                      AppMessage.UpdatedEditDesignField({
                        field: "sku",
                        value,
                      }),
                  })
                    .attr("maxlength", String(MAX_CODE_LEN))
                    .class(
                      "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
                    )
                )
              ),
              h.div.class("space-y-2").children(
                h.p.class("font-medium").children("Precios (en pesos $)"),
                h.div.class("grid gap-3 sm:grid-cols-3").children(
                  h.div
                    .class(
                      "flex flex-col justify-center rounded-xl border border-border bg-surface/70 px-3 py-2"
                    )
                    .children(
                      h.span
                        .class("font-medium text-muted-foreground")
                        .children("Costo (por insumos)"),
                      h.span
                        .class("text-base font-semibold tabular-nums")
                        .children(formatMoneyMicros(entry.unitCostMicros)),
                      h.span
                        .class("text-[11px] text-muted-foreground")
                        .children("Calculado automáticamente.")
                    ),
                  h.label.class("block space-y-1 font-medium").children(
                    h.span.children("Venta a local ($, opcional)"),
                    Input(h, {
                      props: {
                        value: model.designEditForm.wholesalePrice,
                        disabled: model.busy,
                      },
                      onUpdate: ({ value }) =>
                        AppMessage.UpdatedEditDesignField({
                          field: "wholesalePrice",
                          value,
                        }),
                    })
                      .attr("type", "number")
                      .attr("step", "any")
                      .attr("min", "0")
                      .attr("placeholder", "Ej: 18000")
                      .class(
                        "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base tabular-nums"
                      )
                  ),
                  h.label.class("block space-y-1 font-medium").children(
                    h.span.children("Venta directa ($, opcional)"),
                    Input(h, {
                      props: {
                        value: model.designEditForm.retailPrice,
                        disabled: model.busy,
                      },
                      onUpdate: ({ value }) =>
                        AppMessage.UpdatedEditDesignField({
                          field: "retailPrice",
                          value,
                        }),
                    })
                      .attr("type", "number")
                      .attr("step", "any")
                      .attr("min", "0")
                      .attr("placeholder", "Ej: 28000")
                      .class(
                        "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base tabular-nums"
                      )
                  )
                )
              ),
              h.label.class("block space-y-1 font-medium").children(
                h.span.children("Notas (opcional)"),
                h.textarea
                  .attr("rows", "3")
                  .attr("maxlength", String(MAX_NOTES_LEN))
                  .attr(
                    "placeholder",
                    "Ej: Medidas, terminaciones, variantes o formas de uso..."
                  )
                  .prop("disabled", model.busy)
                  .value(model.designEditForm.notes)
                  .on("input", ({ value }) =>
                    AppMessage.UpdatedEditDesignField({ field: "notes", value })
                  )
                  .class(
                    "min-h-24 w-full rounded-xl border border-border bg-surface px-3 py-2 text-base"
                  )
              ),
              h.div.class("flex justify-end gap-2").children(
                Button(h, {
                  props: { disabled: model.busy },
                  onPress: AppMessage.ClosedDesignEditor(),
                })
                  .class(
                    "min-h-10 rounded-xl border border-border bg-surface px-4 text-xs font-semibold hover:bg-muted"
                  )
                  .children("Cancelar"),
                Button(h, {
                  props: { disabled: model.busy, focusableWhenDisabled: true },
                  onPress: AppMessage.SubmittedEditDesign(),
                })
                  .class(
                    "min-h-10 rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground"
                  )
                  .children("Guardar cambios")
              )
            )
        : null,

      isEditingRecipe
        ? renderRecipeLinesEditor(h, {
            comboboxKey: `recipe-material-picker-${entry.design.id}`,
            lines: model.recipeEditor.lines,
            addMaterialId: model.recipeEditor.addMaterialId,
            addMaterialQuery: model.recipeEditor.addMaterialQuery,
            addMaterialOpen: model.recipeEditor.addMaterialOpen,
            addQty: model.recipeEditor.addQty,
            busy: model.busy,
            materialsById,
            allMaterials,
            containerClass:
              "space-y-3 rounded-xl border border-border bg-muted/40 p-3.5 text-xs",
            title: "Qué lleva 1 pieza",
            subtitle: null,
            showSaveButton: true,
            onTogglePicker: (open) =>
              AppMessage.ToggledRecipeMaterialPicker({ open }),
            onPickMaterial: (materialId) =>
              AppMessage.PickedRecipeMaterial({ materialId }),
            onUpdateQuery: (query, clearSelection) =>
              AppMessage.UpdatedRecipeMaterialQuery({ query, clearSelection }),
            onUpdateAddQty: (value) =>
              AppMessage.UpdatedRecipeAddField({ field: "addQty", value }),
            onAddLine: () => AppMessage.AddedRecipeDraftLine(),
            onUpdateLineQty: (materialId, value) =>
              AppMessage.UpdatedRecipeLineQty({ materialId, value }),
            onRemoveLine: (materialId) =>
              AppMessage.RemovedRecipeDraftLine({ materialId }),
          })
        : null
    );
};

const renderDesignBuildBadge = (
  h: Html.H<AppMessage>,
  entry: DesignWithRecipe
) => {
  if (entry.recipe.length === 0) {
    return h.span.class("truncate").children("Sin lista");
  }
  if (entry.canBuild === 0)
    return h.span.class(ds.badge.low).children("Faltan insumos");
  if (entry.canBuild <= 1) {
    return h.span.class(ds.badge.low).children(`Armás ${entry.canBuild}`);
  }
  return h.span.class("shrink-0").children(`Armás ${entry.canBuild}`);
};

const renderDesignShelfCard = (
  h: Html.H<AppMessage>,
  entry: DesignWithRecipe,
  options: {
    readonly fullWidth: boolean;
    readonly returnToCategory: Option.Option<string>;
  }
) => {
  const [coverPhoto] = entry.photos;
  const priceText = formatMoneyMicros(getDesignCardPriceMicros(entry));
  const isLowBuildable = entry.recipe.length > 0 && entry.canBuild <= 1;

  return Button(h, {
    props: { disabled: false },
    onPress: AppMessage.OpenedDesignDetail({
      designId: entry.design.id,
      returnToCategory: options.returnToCategory,
    }),
  })
    .key(entry.design.id)
    .class(
      `${ds.card.base} ${
        options.fullWidth ? "w-full" : "w-38 shrink-0 snap-start sm:w-44"
      } block p-2 text-left transition hover:border-primary/50`
    )
    .children(
      h.div
        .class(
          "mb-2 flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-muted/70"
        )
        .children(
          coverPhoto
            ? h.img
                .attr("src", coverPhoto.url)
                .attr("alt", entry.design.name)
                .class("h-full w-full object-cover")
            : makeDesignsIcon(h, "h-8 w-8 text-muted-foreground/45")
        ),
      h.p
        .class("truncate text-xs font-semibold text-foreground")
        .children(entry.design.name),
      h.div
        .class(
          "mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums"
        )
        .children(
          renderDesignBuildBadge(h, entry),
          isLowBuildable
            ? null
            : h.span.class("text-muted-foreground/70").children("·"),
          h.span.class("truncate").children(priceText)
        ),
      entry.design.finishedStockQty > 0
        ? h.div
            .class("mt-1.5 flex items-center gap-1")
            .children(
              h.span
                .class(ds.badge.success)
                .children(`${entry.design.finishedStockQty} en taller`)
            )
        : null
    );
};

const renderDesignShelf = (h: Html.H<AppMessage>, shelf: DesignShelf) =>
  h.section
    .key(shelf.category)
    .class("space-y-2.5")
    .children(
      h.div.class("flex items-center justify-between gap-2").children(
        h.h2
          .class("text-sm font-semibold text-foreground")
          .children(`${shelf.label} (${shelf.items.length})`),
        Button(h, {
          props: { disabled: false },
          onPress: AppMessage.OpenedDesignCategory({
            category: shelf.category,
          }),
        })
          .attr("aria-label", `Ver todos en ${shelf.label}`)
          .class(ds.btn.link)
          .children(
            h.span.children("Ver todos"),
            makeChevronRightIcon(h, "h-3.5 w-3.5")
          )
      ),
      h.div
        .class(
          "no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1.5"
        )
        .children(
          ...shelf.items.map((entry) =>
            renderDesignShelfCard(h, entry, {
              fullWidth: false,
              returnToCategory: Option.none(),
            })
          )
        )
    );

const renderShelvesBody = (
  h: Html.H<AppMessage>,
  model: ViewModel,
  shelves: ReadonlyArray<DesignShelf>,
  isTopNewFormOpen: boolean
) => {
  if (model.workspace.designs.length === 0) {
    return h.div.class(ds.card.empty).children(
      h.p
        .class("text-sm text-muted-foreground")
        .children(
          "Todavía no hay modelos. Creá tu primer collar, pulsera o par de aros."
        ),
      isTopNewFormOpen
        ? null
        : Button(h, {
            props: { disabled: model.busy },
            onPress: AppMessage.ToggledNewDesignForm(),
          })
            .class(ds.btn.primaryBlock)
            .children("+ Crear primer modelo")
    );
  }
  if (shelves.length === 0) {
    return h.div.class(ds.card.empty).children(
      h.p
        .class("text-sm text-muted-foreground")
        .children(
          "No encontramos modelos con esa búsqueda. Probá buscar por nombre, tipo, código o insumo."
        ),
      Button(h, {
        props: { disabled: false },
        onPress: AppMessage.UpdatedDesignSearch({ value: "" }),
      })
        .class(ds.btn.secondary)
        .children("Limpiar búsqueda")
    );
  }
  return h.div
    .class("space-y-5")
    .children(...shelves.map((shelf) => renderDesignShelf(h, shelf)));
};

export function renderDesignsView(h: Html.H<AppMessage>, model: ViewModel) {
  const materialsById = new Map(
    model.workspace.materials.map((m) => [m.id, m])
  );
  const isTopNewFormOpen =
    model.designForm.open && model.designForm.anchorDesignId === null;

  const filteredDesigns = filterDesigns(
    model.workspace.designs,
    model.designSearch,
    materialsById
  );

  const renderShelvesView = () => {
    const shelves = groupDesignsByCategory(
      filteredDesigns,
      model.workspace.customDesignTypes
    );

    return h.div
      .key("designs-shelves")
      .class("space-y-4")
      .children(
        h.div.class("flex items-center justify-between gap-3").children(
          h.h1
            .class("text-xl font-semibold tracking-tight text-foreground")
            .children("Modelos"),
          Button(h, {
            props: { disabled: model.busy },
            onPress: AppMessage.ToggledNewDesignForm(),
          })
            .class(ds.btn.primaryPill)
            .children(isTopNewFormOpen ? "Cerrar" : "+ Nuevo")
        ),

        isTopNewFormOpen
          ? renderNewDesignForm(
              h,
              model,
              false,
              materialsById,
              model.workspace.materials
            )
          : null,

        renderSearchField(h, {
          value: model.designSearch,
          placeholder: "Buscar modelo...",
          ariaLabel: "Buscar modelo",
          onUpdate: (value) => AppMessage.UpdatedDesignSearch({ value }),
        }),

        shelves.length > 1
          ? h.div.class("flex gap-2 overflow-x-auto").children(
              ...shelves.map((shelf) =>
                Button(h, {
                  props: { disabled: false },
                  onPress: AppMessage.OpenedDesignCategory({
                    category: shelf.category,
                  }),
                })
                  .class(`${ds.btn.soft} shrink-0`)
                  .children(shelf.label)
              )
            )
          : null,
        renderShelvesBody(h, model, shelves, isTopNewFormOpen)
      );
  };

  return DesignBrowseState.match(model.designBrowseState, {
    Shelves: renderShelvesView,

    CategoryGrid: ({ category }) => {
      const categoryLabel = formatDesignShelfLabel(category);
      const items = filteredDesigns.filter(
        (entry) => entry.design.category === category
      );

      return h.div
        .key(`designs-grid-${category}`)
        .class("space-y-4")
        .children(
          h.div.class("flex items-center justify-between gap-3").children(
            Button(h, {
              props: { disabled: false },
              onPress: AppMessage.ClosedDesignCategory(),
            })
              .class(
                "inline-flex min-h-10 items-center gap-1 rounded-xl px-2 py-1.5 text-sm font-semibold text-primary-text transition hover:bg-accent"
              )
              .children(
                makeChevronLeftIcon(h, "h-4 w-4"),
                h.span.children("Modelos")
              ),
            Button(h, {
              props: { disabled: model.busy },
              onPress: AppMessage.ToggledNewDesignForm(),
            })
              .class(ds.btn.primaryPill)
              .children(isTopNewFormOpen ? "Cerrar" : "+ Nuevo")
          ),

          h.h1
            .class("text-xl font-semibold tracking-tight text-foreground")
            .children(`${categoryLabel} (${items.length})`),

          isTopNewFormOpen
            ? renderNewDesignForm(
                h,
                model,
                false,
                materialsById,
                model.workspace.materials
              )
            : null,

          renderSearchField(h, {
            value: model.designSearch,
            placeholder: "Buscar modelo...",
            ariaLabel: "Buscar modelo",
            onUpdate: (value) => AppMessage.UpdatedDesignSearch({ value }),
          }),

          items.length === 0
            ? h.div.class(ds.card.empty).children(
                h.p
                  .class("text-sm text-muted-foreground")
                  .children(
                    model.designSearch.trim().length > 0
                      ? `No encontramos modelos con esa búsqueda en ${categoryLabel}.`
                      : `Todavía no tenés modelos en ${categoryLabel}.`
                  ),
                h.div.class("flex flex-wrap justify-center gap-2").children(
                  model.designSearch.trim().length > 0
                    ? Button(h, {
                        props: { disabled: false },
                        onPress: AppMessage.UpdatedDesignSearch({ value: "" }),
                      })
                        .class(ds.btn.secondary)
                        .children("Limpiar búsqueda")
                    : null,
                  Button(h, {
                    props: { disabled: false },
                    onPress: AppMessage.ClosedDesignCategory(),
                  })
                    .class(ds.btn.soft)
                    .children(
                      model.designSearch.trim().length > 0
                        ? "Buscar en todos los modelos"
                        : "Ver todos los modelos"
                    )
                )
              )
            : h.div.class("grid grid-cols-2 gap-3 sm:grid-cols-3").children(
                ...items.map((entry) =>
                  renderDesignShelfCard(h, entry, {
                    fullWidth: true,
                    returnToCategory: Option.some(category),
                  })
                )
              )
        );
    },

    Detail: ({ designId, returnToCategory }) => {
      const found = model.workspace.designs.find(
        (entry) => entry.design.id === designId
      );
      if (!found) {
        return renderShelvesView();
      }
      const backLabel = Option.match(returnToCategory, {
        onNone: () => "Modelos",
        onSome: formatDesignShelfLabel,
      });

      return h.div
        .key(`designs-detail-${designId}`)
        .class("space-y-4")
        .children(
          h.div.class("flex items-center justify-between gap-3").children(
            Button(h, {
              props: { disabled: false },
              onPress: AppMessage.ClosedDesignDetail(),
            })
              .class(
                "inline-flex min-h-10 items-center gap-1 rounded-xl px-2 py-1.5 text-sm font-semibold text-primary-text transition hover:bg-accent"
              )
              .children(
                makeChevronLeftIcon(h, "h-4 w-4"),
                h.span.children(backLabel)
              )
          ),

          renderDesignCard(
            h,
            found,
            materialsById,
            model.workspace.materials,
            model
          )
        );
    },
  });
}
