import { Button, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import {
  DESIGN_CATEGORIES,
  computeLineCostMicros,
  formatMoneyMicros,
  formatQtyWithUnit,
  type DesignWithRecipe,
  type Material,
} from "../domain/types.ts";
import {
  AppMessage,
  computeDraftRecipeCostMicros,
  type AppModel,
} from "./model.ts";

const renderSelectOptions = (
  h: Html.H<AppMessage>,
  options: ReadonlyArray<{ readonly value: string; readonly label: string }>,
  selectedValue: string
) =>
  options.map((opt) => {
    const base = h.option.attr("value", opt.value);
    return (
      opt.value === selectedValue ? base.attr("selected", "") : base
    ).children(opt.label);
  });

const renderNewDesignForm = (h: Html.H<AppMessage>, model: AppModel) => {
  const f = model.designForm;
  if (!f.open) return null;

  return h.section
    .class(
      "space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-xs"
    )
    .children(
      h.h2.class("text-base font-semibold").children("New Accessory Design"),
      h.div.class("grid gap-3 sm:grid-cols-2").children(
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Design Name"),
          Input(h, {
            props: { value: f.name, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewDesignField({ field: "name", value }),
          })
            .attr("placeholder", "e.g. Perla Classic Necklace")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Category"),
          h.select
            .on("change", ({ value }) =>
              AppMessage.UpdatedNewDesignField({ field: "category", value })
            )
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm capitalize"
            )
            .children(
              ...renderSelectOptions(
                h,
                DESIGN_CATEGORIES.map((c) => ({ value: c, label: c })),
                f.category
              )
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("SKU (Optional)"),
          Input(h, {
            props: { value: f.sku, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewDesignField({ field: "sku", value }),
          })
            .attr("placeholder", "e.g. NCK-PRL-01")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
            )
        ),
        h.label.class("block space-y-1 text-xs font-medium").children(
          h.span.children("Retail Price ($, Optional)"),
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
            .attr("placeholder", "e.g. 38.00")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
            )
        )
      ),
      h.div.class("flex items-center justify-end gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ToggledNewDesignForm(),
        })
          .class(
            "min-h-10 rounded-xl border border-border px-4 text-xs font-semibold hover:bg-muted"
          )
          .children("Cancel"),
        Button(h, {
          props: { disabled: model.busy, focusableWhenDisabled: true },
          onPress: AppMessage.SubmittedNewDesign(),
        })
          .class(
            "min-h-10 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-95"
          )
          .children("Create Design")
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

  return h.article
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
                .class("text-xs capitalize text-muted-foreground")
                .children(
                  entry.design.sku
                    ? `${entry.design.category} · ${entry.design.sku}`
                    : entry.design.category
                )
            ),
          h.div
            .class("shrink-0 text-right tabular-nums")
            .children(
              h.p
                .class("text-sm font-bold")
                .children(`${formatMoneyMicros(entry.unitCostMicros)} cost`),
              h.p
                .class("text-xs text-muted-foreground")
                .children(
                  entry.design.retailPriceMicros === null
                    ? `Can build ${entry.canBuild}`
                    : `Retail ${formatMoneyMicros(entry.design.retailPriceMicros)} · Can build ${entry.canBuild}`
                )
            )
        ),

      entry.recipe.length === 0
        ? h.p
            .class("text-xs text-muted-foreground")
            .children("No Recipe materials recorded yet.")
        : h.ul
            .class("space-y-1 rounded-xl bg-muted/50 px-3 py-2 text-xs")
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
                        : `Unknown material (${line.materialId})`
                    ),
                    h.span
                      .class("font-medium text-muted-foreground")
                      .children(formatMoneyMicros(lineCost))
                  );
              })
            ),

      h.div.class("flex flex-wrap gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: isEditing
            ? AppMessage.ClosedRecipeEditor()
            : AppMessage.OpenedRecipeEditor({ designId: entry.design.id }),
        })
          .class(
            "min-h-9 rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold hover:opacity-90"
          )
          .children(isEditing ? "Close Recipe Editor" : "Edit Recipe")
      ),

      isEditing
        ? h.div
            .class(
              "space-y-3 rounded-xl border border-border bg-muted/40 p-3 text-xs"
            )
            .children(
              h.div
                .class("flex items-center justify-between")
                .children(
                  h.p.class("font-semibold").children("Recipe for 1 Unit"),
                  h.p
                    .class("font-semibold tabular-nums")
                    .children(
                      `Live cost: ${formatMoneyMicros(draftCostMicros)}`
                    )
                ),
              ...model.recipeEditor.lines.map((line) => {
                const mat = materialsById.get(line.materialId);
                return h.div
                  .class(
                    "flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
                  )
                  .children(
                    h.span
                      .class("min-w-0 flex-1 truncate font-medium")
                      .children(
                        mat ? `${mat.name} (${mat.unit})` : line.materialId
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
                        "min-h-8 w-20 rounded-lg border border-border bg-background px-2 text-center text-xs tabular-nums"
                      ),
                    Button(h, {
                      props: { disabled: model.busy },
                      onPress: AppMessage.RemovedRecipeDraftLine({
                        materialId: line.materialId,
                      }),
                    })
                      .class(
                        "min-h-8 rounded-lg border border-border px-2 text-xs text-danger hover:bg-muted"
                      )
                      .children("Remove")
                  );
              }),

              allMaterials.length === 0
                ? h.p
                    .class("text-muted-foreground")
                    .children("Add Materials first before building a Recipe.")
                : h.div.class("flex flex-wrap items-center gap-2").children(
                    h.select
                      .on("change", ({ value }) =>
                        AppMessage.UpdatedRecipeAddField({
                          field: "addMaterialId",
                          value,
                        })
                      )
                      .class(
                        "min-h-9 min-w-40 flex-1 rounded-lg border border-border bg-surface px-2.5 text-xs"
                      )
                      .children(
                        ...renderSelectOptions(
                          h,
                          allMaterials.map((m) => ({
                            value: m.id,
                            label: `${m.name} (${m.unit})`,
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
                        "min-h-9 w-20 rounded-lg border border-border bg-surface px-2 text-center text-xs tabular-nums"
                      ),
                    Button(h, {
                      props: { disabled: model.busy },
                      onPress: AppMessage.AddedRecipeDraftLine(),
                    })
                      .class(
                        "min-h-9 rounded-lg border border-border bg-surface px-3 text-xs font-semibold hover:bg-muted"
                      )
                      .children("+ Add Line")
                  ),

              h.div.class("flex justify-end").children(
                Button(h, {
                  props: { disabled: model.busy, focusableWhenDisabled: true },
                  onPress: AppMessage.SubmittedRecipe(),
                })
                  .class(
                    "min-h-9 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground"
                  )
                  .children("Save Recipe")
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
          .children("Designs & Recipes"),
        h.p
          .class("text-xs text-muted-foreground")
          .children(
            "Build each Design once and save the exact Materials per 1 unit."
          )
      ),
      Button(h, {
        props: { disabled: model.busy },
        onPress: AppMessage.ToggledNewDesignForm(),
      })
        .class(
          "min-h-10 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95"
        )
        .children(model.designForm.open ? "Close Form" : "+ New Design")
    ),

    renderNewDesignForm(h, model),

    model.workspace.designs.length === 0
      ? h.div
          .class(
            "rounded-2xl border border-dashed border-border bg-surface p-6 text-center text-sm text-muted-foreground"
          )
          .children(
            "No Designs yet. Create your first necklace, bracelet, or earring Design."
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
