import { Button, FileDrop, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import {
  CUSTOM_DESIGN_CATEGORY_VALUE,
  DESIGN_CATEGORIES,
  MAX_DESIGN_PHOTOS,
  computeLineCostMicros,
  formatDesignCategoryLabel,
  formatMoneyMicros,
  formatQtyWithUnit,
  formatUnitShort,
  type DesignWithRecipe,
  type Material,
} from "../domain/types.ts";
import { AppRoute } from "../routes.ts";
import {
  AppMessage,
  computeDraftRecipeCostMicros,
  type AppModel,
} from "./model.ts";
import { renderSelectOptions } from "./shared.ts";

const MAIN_DESIGN_CATEGORIES = DESIGN_CATEGORIES.filter((c) => c !== "other");

const renderNewDesignForm = (h: Html.H<AppMessage>, model: AppModel) => {
  const f = model.designForm;
  if (!f.open) return null;

  const typeOptions = [
    ...MAIN_DESIGN_CATEGORIES.map((c) => ({
      value: c,
      label: formatDesignCategoryLabel(c),
    })),
    ...model.workspace.customDesignTypes.map((name) => ({
      value: name,
      label: name,
    })),
    { value: "other", label: formatDesignCategoryLabel("other") },
    {
      value: CUSTOM_DESIGN_CATEGORY_VALUE,
      label: "+ Agregar nuevo tipo...",
    },
  ];
  const canAddMorePhotos = f.photos.length < MAX_DESIGN_PHOTOS;

  return h.section
    .class(
      "space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-xs sm:p-5"
    )
    .children(
      h.h2.class("text-base font-semibold").children("Nuevo modelo"),
      h.div.class("grid gap-3.5 sm:grid-cols-2").children(
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Nombre del modelo"),
          Input(h, {
            props: { value: f.name, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewDesignField({ field: "name", value }),
          })
            .attr("placeholder", "Ej: Collar Perla Clásico")
            .class(
              "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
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
                "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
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
              "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Precio de venta en pesos ($, opcional)"),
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
              "min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base tabular-nums"
            )
        )
      ),
      h.div.class("space-y-2.5").children(
        h.div
          .class("flex items-center justify-between text-xs font-medium")
          .children(
            h.span.children("Fotos (opcional)"),
            h.span
              .class("text-muted-foreground tabular-nums")
              .children(`${f.photos.length}/${MAX_DESIGN_PHOTOS}`)
          ),
        FileDrop(h, {
          key: "new-design-photos",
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
            Rejected: ({ reason }) =>
              AppMessage.RejectedDesignPhotos({ reason }),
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
                  .children(
                    (() => {
                      if (f.preparingPhotos) return "Preparando fotos...";
                      if (!canAddMorePhotos) return "Máximo de fotos alcanzado";
                      return f.photos.length === 0
                        ? "Sacar o elegir fotos"
                        : "Agregar más fotos";
                    })()
                  ),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(
                    `Podés elegir varias fotos juntas o ir agregando de a una (hasta ${MAX_DESIGN_PHOTOS}).`
                  )
              ),
        }),
        f.photos.length > 0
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
      ),

      h.div.class("flex items-center justify-end gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ToggledNewDesignForm(),
        })
          .class(
            "min-h-11 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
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
          .children("Guardar modelo")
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
  const isEditing = model.recipeEditor.designId === entry.design.id;
  const draftCostMicros = isEditing
    ? computeDraftRecipeCostMicros(model.recipeEditor.lines, materialsById)
    : entry.unitCostMicros;

  const catLabel = formatDesignCategoryLabel(entry.design.category);
  const canAddCardPhotos = entry.photos.length < MAX_DESIGN_PHOTOS;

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
          h.div
            .class("shrink-0 text-right tabular-nums")
            .children(
              h.p
                .class("text-sm font-bold")
                .children(`Costo: ${formatMoneyMicros(entry.unitCostMicros)}`),
              h.p
                .class("text-xs text-muted-foreground")
                .children(
                  entry.design.retailPriceMicros === null
                    ? `Podés armar ${entry.canBuild}`
                    : `Venta ${formatMoneyMicros(entry.design.retailPriceMicros)} · Armás ${entry.canBuild}`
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
          onPress: isEditing
            ? AppMessage.ClosedRecipeEditor()
            : AppMessage.OpenedRecipeEditor({ designId: entry.design.id }),
        })
          .class(
            "min-h-10 rounded-xl bg-accent px-4 py-2 text-xs font-semibold hover:opacity-90"
          )
          .children(
            (() => {
              if (isEditing) return "Cerrar";
              return entry.recipe.length === 0
                ? "Cargar insumos usados"
                : "Editar receta";
            })()
          ),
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

      isEditing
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
                : h.div.class("flex flex-wrap items-center gap-2").children(
                    h.select
                      .on("change", ({ value }) =>
                        AppMessage.UpdatedRecipeAddField({
                          field: "addMaterialId",
                          value,
                        })
                      )
                      .class(
                        "min-h-10 min-w-44 flex-1 rounded-xl border border-border bg-surface px-3 text-base"
                      )
                      .children(
                        ...renderSelectOptions(
                          h,
                          allMaterials.map((m) => ({
                            value: m.id,
                            label: `${m.name} (${formatUnitShort(m.unit)})`,
                          })),
                          model.recipeEditor.addMaterialId
                        )
                      ),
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
                      .attr("type", "number")
                      .attr("step", "any")
                      .class(
                        "min-h-10 w-20 rounded-xl border border-border bg-surface px-2 text-center text-base tabular-nums"
                      ),
                    Button(h, {
                      props: { disabled: model.busy },
                      onPress: AppMessage.AddedRecipeDraftLine(),
                    })
                      .class(
                        "min-h-10 rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold hover:bg-muted"
                      )
                      .children("+ Agregar")
                  ),

              h.div.class("flex justify-end").children(
                Button(h, {
                  props: { disabled: model.busy, focusableWhenDisabled: true },
                  onPress: AppMessage.SubmittedRecipe(),
                })
                  .class(
                    "min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
                  )
                  .children("Guardar receta")
              )
            )
        : null
    );
};

export function renderDesignsView(h: Html.H<AppMessage>, model: AppModel) {
  const materialsById = new Map(
    model.workspace.materials.map((m) => [m.id, m])
  );

  return h.div.class("space-y-5").children(
    h.div.class("flex flex-wrap items-center justify-between gap-3").children(
      h.div.children(
        h.h1
          .class("text-lg font-semibold tracking-tight sm:text-xl")
          .children("Modelos y recetas"),
        h.p
          .class("text-xs text-muted-foreground")
          .children(
            "Armá cada modelo una vez y guardá qué lleva. Argolla calcula stock y costos solo."
          )
      ),
      Button(h, {
        props: { disabled: model.busy },
        onPress: AppMessage.ToggledNewDesignForm(),
      })
        .class(
          "min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-95"
        )
        .children(model.designForm.open ? "Cerrar" : "+ Nuevo modelo")
    ),

    renderNewDesignForm(h, model),

    model.workspace.designs.length === 0
      ? h.div
          .class(
            "space-y-3 rounded-2xl border border-dashed border-border bg-surface p-6 text-center"
          )
          .children(
            h.p
              .class("text-sm text-muted-foreground")
              .children(
                "Todavía no hay modelos. Creá tu primer collar, pulsera o par de aros."
              ),
            model.designForm.open
              ? null
              : Button(h, {
                  props: { disabled: model.busy },
                  onPress: AppMessage.ToggledNewDesignForm(),
                })
                  .class(
                    "min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
                  )
                  .children("+ Crear primer modelo")
          )
      : h.div
          .class("space-y-3")
          .children(
            ...model.workspace.designs.map((d) =>
              renderDesignCard(
                h,
                d,
                materialsById,
                model.workspace.materials,
                model
              )
            )
          )
  );
}
