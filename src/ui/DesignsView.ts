import { Button, Combobox, FileDrop, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";
import { Function, Option } from "effect";

import {
  CUSTOM_DESIGN_CATEGORY_VALUE,
  DESIGN_CATEGORIES,
  MAX_DESIGN_PHOTOS,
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
  filterRecipeMaterials,
  formatMaterialOptionLabel,
  type AppModel,
} from "./model.ts";
import { renderSelectOptions } from "./shared.ts";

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

const computeCopiedRecipeCostMicros = (
  lines: ReadonlyArray<{
    readonly materialId: string;
    readonly qtyPerUnitMillis: number;
  }>,
  materialsById: ReadonlyMap<string, Material>
): number => {
  let total = 0;
  for (const line of lines) {
    const mat = materialsById.get(line.materialId);
    if (mat) {
      total += computeLineCostMicros(
        line.qtyPerUnitMillis,
        mat.currentUnitCostMicros
      );
    }
  }
  return total;
};

const renderDesignFormPhotosSection = (
  h: Html.H<AppMessage>,
  model: AppModel,
  isInlineDuplicate: boolean
) => {
  const f = model.designForm;
  const totalPhotoCount = f.copiedPhotos.length + f.photos.length;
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
                `Podés elegir varias fotos juntas o ir agregando de a una (hasta ${MAX_DESIGN_PHOTOS}).`
              )
          ),
    }),
    totalPhotoCount > 0
      ? h.div.class("grid grid-cols-3 gap-2.5 sm:grid-cols-4").children(
          ...f.copiedPhotos.map((photo, index) =>
            h.div
              .key(`copied-${photo.id}`)
              .class(
                "relative aspect-square overflow-hidden rounded-xl border border-border bg-muted"
              )
              .children(
                h.img
                  .attr("src", photo.url)
                  .attr("alt", `Foto copiada ${index + 1}`)
                  .class("h-full w-full object-cover"),
                Button(h, {
                  props: {
                    disabled: model.busy || f.preparingPhotos,
                  },
                  onPress: AppMessage.RemovedCopiedDesignPhoto({
                    photoId: photo.id,
                  }),
                })
                  .attr("aria-label", `Quitar foto copiada ${index + 1}`)
                  .class(
                    "absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-background/90 text-xs font-bold text-foreground shadow-sm hover:bg-background"
                  )
                  .children("×")
              )
          ),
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

const renderCopiedRecipeToggle = (
  h: Html.H<AppMessage>,
  model: AppModel,
  isInlineDuplicate: boolean,
  materialsById: ReadonlyMap<string, Material>
) => {
  const f = model.designForm;
  if (!isInlineDuplicate || f.copyRecipeLines.length === 0) return null;
  const copiedRecipePreview = f.copyRecipeLines
    .map((line) => materialsById.get(line.materialId)?.name ?? line.materialId)
    .join(", ");
  const unitWord = f.copyRecipeLines.length === 1 ? "insumo" : "insumos";
  return h.label
    .class(
      "flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-surface p-3 text-xs"
    )
    .children(
      h.input
        .attr("type", "checkbox")
        .attr("aria-label", "Copiar materiales del modelo")
        .prop("checked", f.includeCopiedRecipe)
        .prop("disabled", model.busy)
        .on("change", () => AppMessage.ToggledCopyDesignRecipe())
        .class("mt-0.5 h-4 w-4 accent-primary"),
      h.div
        .class("min-w-0 flex-1 space-y-0.5")
        .children(
          h.p
            .class("font-semibold text-foreground")
            .children(
              `Copiar materiales (${f.copyRecipeLines.length} ${unitWord})`
            ),
          h.p
            .class("truncate text-[11px] text-muted-foreground")
            .children(copiedRecipePreview)
        )
    );
};

const renderNewDesignForm = (
  h: Html.H<AppMessage>,
  model: AppModel,
  isInlineDuplicate: boolean,
  materialsById: ReadonlyMap<string, Material>
) => {
  const f = model.designForm;
  if (!f.open) return null;

  const typeOptions = buildTypeOptions(model.workspace.customDesignTypes);
  const fieldBg = isInlineDuplicate ? "bg-surface" : "bg-background";
  const containerClass = isInlineDuplicate
    ? "space-y-4 rounded-xl border border-border bg-muted/40 p-3.5"
    : "space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-xs sm:p-5";
  const copiedRecipeCostMicros = f.includeCopiedRecipe
    ? computeCopiedRecipeCostMicros(f.copyRecipeLines, materialsById)
    : 0;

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
          h.span.children("Nombre del modelo"),
          Input(h, {
            props: { value: f.name, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewDesignField({ field: "name", value }),
          })
            .attr("placeholder", "Ej: Collar Perla Clásico")
            .class(
              `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base`
            )
        ),
      h.div.class("space-y-1.5 text-xs font-medium").children(
        h.label.class("block space-y-1").children(
          h.span.children("Tipo"),
          h.select
            .attr("aria-label", "Tipo")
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
          .attr("placeholder", "Ej: COL-PRL-01")
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base`
          )
      )
    ),

    h.div.class("space-y-2").children(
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
              .children(formatMoneyMicros(copiedRecipeCostMicros)),
            h.span
              .class("text-[11px] text-muted-foreground")
              .children(
                isInlineDuplicate &&
                  f.includeCopiedRecipe &&
                  f.copyRecipeLines.length > 0
                  ? "Copiado de los materiales originales."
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
    ),

    renderCopiedRecipeToggle(h, model, isInlineDuplicate, materialsById),

    renderDesignFormPhotosSection(h, model, isInlineDuplicate),

    h.label.class("block space-y-1 text-xs font-medium").children(
      h.span.children("Notas (opcional)"),
      h.textarea
        .attr("rows", "3")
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

const renderDesignCard = (
  h: Html.H<AppMessage>,
  entry: DesignWithRecipe,
  materialsById: ReadonlyMap<string, Material>,
  allMaterials: ReadonlyArray<Material>,
  model: AppModel
) => {
  const isEditingRecipe = model.recipeEditor.designId === entry.design.id;
  const isEditingDetails = model.designEditForm.designId === entry.design.id;
  const isDuplicating =
    model.designForm.open &&
    model.designForm.anchorDesignId === entry.design.id;
  const draftCostMicros = isEditingRecipe
    ? computeDraftRecipeCostMicros(model.recipeEditor.lines, materialsById)
    : entry.unitCostMicros;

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
          h.div.children(
            h.span
              .class("block text-muted-foreground")
              .children("Venta a local"),
            h.span
              .class("text-sm font-semibold")
              .children(
                entry.design.wholesalePriceMicros === null
                  ? "—"
                  : formatMoneyMicros(entry.design.wholesalePriceMicros)
              )
          ),
          h.div.children(
            h.span
              .class("block text-muted-foreground")
              .children("Venta directa"),
            h.span
              .class("text-sm font-semibold")
              .children(
                entry.design.retailPriceMicros === null
                  ? "—"
                  : formatMoneyMicros(entry.design.retailPriceMicros)
              )
          )
        ),

      entry.photos.length > 0
        ? h.div.class("flex gap-2.5 overflow-x-auto pb-1").children(
            ...entry.photos.map((photo, index) =>
              h.div
                .key(photo.id)
                .class(
                  "relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-border bg-muted"
                )
                .children(
                  h.img
                    .attr("src", photo.url)
                    .attr("alt", `${entry.design.name} — foto ${index + 1}`)
                    .class("h-full w-full object-cover"),
                  Button(h, {
                    props: { disabled: model.busy },
                    onPress: AppMessage.RequestedDeleteDesignPhoto({
                      designId: entry.design.id,
                      photoId: photo.id,
                    }),
                  })
                    .attr(
                      "aria-label",
                      `Eliminar foto ${index + 1} de ${entry.design.name}`
                    )
                    .class(
                      "absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-background/90 text-xs font-bold text-foreground shadow-sm hover:bg-background"
                    )
                    .children("×")
                )
            )
          )
        : null,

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
            .children("Todavía no cargaste los insumos.")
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
                    h.span.children(
                      mat
                        ? `${formatQtyWithUnit(line.qtyPerUnitMillis, mat.unit)} · ${mat.name}`
                        : `Insumo borrado (${line.materialId})`
                    ),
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

      isDuplicating ? renderNewDesignForm(h, model, true, materialsById) : null,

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
                    h.span.children("Nombre del modelo"),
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
                    }).class(
                      "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
                    )
                  ),
                h.div.class("space-y-1.5 font-medium").children(
                  h.label.class("block space-y-1").children(
                    h.span.children("Tipo"),
                    h.select
                      .attr("aria-label", "Tipo")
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
                    ? Input(h, {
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
                        .attr("placeholder", "Ej: Choker, Llavero, Strap")
                        .class(
                          "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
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
                  }).class(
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
        ? h.div
            .class(
              "space-y-3 rounded-xl border border-border bg-muted/40 p-3.5 text-xs"
            )
            .children(
              h.div
                .class("flex items-center justify-between")
                .children(
                  h.p
                    .class("text-sm font-semibold")
                    .children("Qué lleva 1 pieza"),
                  h.p
                    .class("text-sm font-semibold tabular-nums")
                    .children(`Costo: ${formatMoneyMicros(draftCostMicros)}`)
                ),
              ...model.recipeEditor.lines.map((line) => {
                const mat = materialsById.get(line.materialId);
                return h.div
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
                      props: { value: line.qty, disabled: model.busy },
                      onUpdate: ({ value }) =>
                        AppMessage.UpdatedRecipeLineQty({
                          materialId: line.materialId,
                          value,
                        }),
                    })
                      .attr("type", "number")
                      .attr("step", "any")
                      .class(
                        "min-h-10 w-20 rounded-lg border border-border bg-background px-2 text-center text-base tabular-nums"
                      ),
                    Button(h, {
                      props: { disabled: model.busy },
                      onPress: AppMessage.RemovedRecipeDraftLine({
                        materialId: line.materialId,
                      }),
                    })
                      .class(
                        "min-h-10 rounded-lg border border-border px-2.5 text-xs text-danger hover:bg-muted"
                      )
                      .children("Quitar")
                  );
              }),

              allMaterials.length === 0
                ? h.div
                    .class(
                      "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border bg-surface p-3"
                    )
                    .children(
                      h.span
                        .class("text-muted-foreground")
                        .children(
                          "Primero cargá tus insumos para poder elegirlos acá."
                        ),
                      h.a
                        .attr("href", AppRoute.Materials.href())
                        .class(
                          "font-semibold text-primary underline underline-offset-2"
                        )
                        .children("Ir a Insumos →")
                    )
                : (() => {
                    const recipeLineIds = new Set(
                      model.recipeEditor.lines.map((line) => line.materialId)
                    );
                    const allItems = allMaterials.map((m) => ({
                      value: m.id,
                      label: formatMaterialOptionLabel(m),
                    }));
                    const filteredItems = filterRecipeMaterials(
                      allMaterials,
                      model.recipeEditor.addMaterialQuery
                    ).map((m) => ({
                      value: m.id,
                      label: formatMaterialOptionLabel(m),
                    }));
                    return h.div
                      .class("flex flex-wrap items-center gap-2")
                      .children(
                        Combobox(h, {
                          key: `recipe-material-picker-${entry.design.id}`,
                          props: {
                            open: model.recipeEditor.addMaterialOpen,
                            value:
                              model.recipeEditor.addMaterialId === ""
                                ? null
                                : model.recipeEditor.addMaterialId,
                            inputValue: model.recipeEditor.addMaterialQuery,
                            items: allItems,
                            filteredItems,
                            autoHighlight: true,
                            openOnInputClick: true,
                            disabled: model.busy,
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
                            RequestedOpen: () =>
                              AppMessage.ToggledRecipeMaterialPicker({
                                open: true,
                              }),
                            RequestedClose: () =>
                              AppMessage.ToggledRecipeMaterialPicker({
                                open: false,
                              }),
                            Picked: ({ value }) =>
                              AppMessage.PickedRecipeMaterial({
                                materialId:
                                  typeof value === "string" && value.length > 0
                                    ? Option.some(value)
                                    : Option.none(),
                              }),
                            RequestedInputValue: ({ inputValue, reason }) =>
                              AppMessage.UpdatedRecipeMaterialQuery({
                                query: inputValue,
                                clearSelection:
                                  reason === "input-change" ||
                                  reason === "input-clear" ||
                                  reason === "clear-press",
                              }),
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
                                  model.recipeEditor.addMaterialQuery.length >
                                    0 ||
                                    model.recipeEditor.addMaterialId.length > 0
                                    ? combobox
                                        .clear({
                                          element: h.button
                                            .attr(
                                              "aria-label",
                                              "Limpiar insumo"
                                            )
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
                                        .attr(
                                          "aria-label",
                                          "Abrir lista de insumos"
                                        )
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
                                        .children(
                                          makeChevronDownIcon(h, "h-4 w-4")
                                        )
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
                                            const mat =
                                              materialsById.get(value);
                                            if (!mat) return null;
                                            const supplier =
                                              mat.supplierName.trim();
                                            const code =
                                              mat.supplierCode.trim();
                                            const metaLine = [
                                              formatUnitShort(mat.unit),
                                              supplier,
                                              code.length > 0 ? `#${code}` : "",
                                              `Stock: ${formatQtyNumber(mat.stockQtyMillis)}`,
                                            ]
                                              .filter((part) => part.length > 0)
                                              .join(" · ");
                                            const alreadyInRecipe =
                                              recipeLineIds.has(mat.id);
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
                        }),
                        Input(h, {
                          props: {
                            value: model.recipeEditor.addQty,
                            disabled: model.busy,
                          },
                          onUpdate: ({ value }) =>
                            AppMessage.UpdatedRecipeAddField({
                              field: "addQty",
                              value,
                            }),
                        })
                          .attr("aria-label", "Cantidad de insumo")
                          .attr("type", "number")
                          .attr("step", "any")
                          .attr("min", "0")
                          .attr("placeholder", "Cant.")
                          .class(
                            "min-h-10 w-24 rounded-xl border border-border bg-surface px-2 text-center text-base tabular-nums"
                          ),
                        Button(h, {
                          props: { disabled: model.busy },
                          onPress: AppMessage.AddedRecipeDraftLine(),
                        })
                          .class(
                            "min-h-10 rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold hover:bg-muted"
                          )
                          .children("+ Agregar")
                      );
                  })(),

              h.div.class("flex justify-end").children(
                Button(h, {
                  props: { disabled: model.busy, focusableWhenDisabled: true },
                  onPress: AppMessage.SubmittedRecipe(),
                })
                  .class(
                    "min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
                  )
                  .children("Guardar materiales")
              )
            )
        : null
    );
};

const renderDesignBuildBadge = (
  h: Html.H<AppMessage>,
  entry: DesignWithRecipe
) => {
  if (entry.recipe.length === 0) {
    return h.span.class("truncate").children("Sin materiales");
  }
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
        )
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
  model: AppModel,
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
    return h.div
      .class(ds.card.empty)
      .children(
        h.p
          .class("text-sm text-muted-foreground")
          .children("No encontramos modelos con esa búsqueda.")
      );
  }
  return h.div
    .class("space-y-5")
    .children(...shelves.map((shelf) => renderDesignShelf(h, shelf)));
};

export function renderDesignsView(h: Html.H<AppMessage>, model: AppModel) {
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
          ? renderNewDesignForm(h, model, false, materialsById)
          : null,

        renderSearchField(h, {
          value: model.designSearch,
          placeholder: "Buscar modelo...",
          ariaLabel: "Buscar modelo",
          onUpdate: (value) => AppMessage.UpdatedDesignSearch({ value }),
        }),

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
            ? renderNewDesignForm(h, model, false, materialsById)
            : null,

          renderSearchField(h, {
            value: model.designSearch,
            placeholder: "Buscar modelo...",
            ariaLabel: "Buscar modelo",
            onUpdate: (value) => AppMessage.UpdatedDesignSearch({ value }),
          }),

          items.length === 0
            ? h.div
                .class(ds.card.empty)
                .children(
                  h.p
                    .class("text-sm text-muted-foreground")
                    .children("No encontramos modelos en esta categoría.")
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
