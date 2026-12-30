import { Button, Combobox, FileDrop, Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";
import { Function, Option } from "effect";

import {
  CUSTOM_SUPPLIER_VALUE,
  MATERIAL_CATEGORIES,
  MAX_CODE_LEN,
  MAX_NAME_LEN,
  MAX_NOTES_LEN,
  formatMoneyMicros,
  formatQtyNumber,
  formatQtyWithUnit,
  formatUnitShort,
  toCostMicros,
  type DesignWithRecipe,
  type Material,
  type MaterialCategory,
  type StockMovementKind,
} from "../domain/types.ts";
import {
  countLowStockMaterials,
  filterMaterials,
  groupMaterials,
  isMaterialGroupExpanded,
  isMaterialLowStock,
  materialGroupStateKey,
  type MaterialGroup,
} from "./catalog.ts";
import { ds, renderSearchField } from "./designSystem.ts";
import {
  makeChevronDownIcon,
  makeChevronRightIcon,
  makeMaterialsIcon,
  makeSearchIcon,
} from "./icons.ts";
import {
  AppMessage,
  computeMaterialUnitCostMicros,
  filterRecipeMaterials,
  formatMaterialOptionLabel,
  parsePositiveDecimal,
  type ViewModel,
  type MaterialGroupMode,
} from "./model.ts";
import { renderRequiredLabel, renderSelectOptions } from "./shared.ts";
import { renderShoppingList } from "./ShoppingList.ts";

const CATEGORY_LABELS: Record<MaterialCategory, string> = {
  chain: "Cadena",
  pearl: "Perla",
  bead: "Mostacilla / cuenta",
  clasp: "Broche",
  finding: "Fornitura / argolla",
  wire: "Alambre / tanza",
  charm: "Dije",
  packaging: "Packaging",
  other: "Otro",
};

const UNIT_OPTIONS = [
  { value: "pcs", label: "Unidades (perlas, broches, dijes)" },
  { value: "strand", label: "Tiras (perlas, cuentas por tira)" },
  { value: "cm", label: "Centímetros (cadenas, alambre)" },
  { value: "g", label: "Gramos (mostacillas, por peso)" },
] as const;

const MOVEMENT_LABELS: Record<StockMovementKind, string> = {
  initial: "Stock inicial",
  purchase: "Compra",
  adjustment: "Ajuste manual",
  build: "Usado en pieza",
  build_void: "Devuelto (armado deshecho)",
  commission_build: "Usado en encargo",
  commission_cancel: "Devuelto (encargo cancelado)",
};

const buildSupplierOptions = (
  suppliers: ReadonlyArray<string>,
  currentValue: string
) => {
  const trimmed = currentValue.trim();
  const hasCurrent =
    trimmed.length === 0 ||
    trimmed === CUSTOM_SUPPLIER_VALUE ||
    suppliers.some((s) => s === trimmed);
  return [
    { value: "", label: "Elegí un local..." },
    ...(hasCurrent ? [] : [{ value: trimmed, label: trimmed }]),
    ...suppliers.map((name) => ({ value: name, label: name })),
    { value: CUSTOM_SUPPLIER_VALUE, label: "Otro (escribir nuevo)..." },
  ];
};

const renderSupplierSelectField = (
  h: Html.H<AppMessage>,
  options: {
    readonly suppliers: ReadonlyArray<string>;
    readonly value: string;
    readonly customValue: string;
    readonly savingCustom: boolean;
    readonly disabled: boolean;
    readonly fieldBg: string;
    readonly controlHeight: string;
    readonly onSelectChange: (value: string) => AppMessage;
    readonly onCustomInput: (value: string) => AppMessage;
    readonly onAddCustom?: (() => AppMessage) | undefined;
  }
) => {
  const supplierOptions = buildSupplierOptions(
    options.suppliers,
    options.value
  );
  return h.div.class("space-y-1.5 text-xs font-medium").children(
    h.label.class("block space-y-1").children(
      renderRequiredLabel(h, "¿Dónde lo comprás?"),
      h.select
        .attr("aria-label", "¿Dónde lo comprás?")
        .attr("aria-required", "true")
        .prop("value", options.value)
        .on("change", ({ value }) => options.onSelectChange(value))
        .class(
          `${options.controlHeight} w-full rounded-xl border border-border ${options.fieldBg} px-3.5 text-base`
        )
        .children(...renderSelectOptions(h, supplierOptions, options.value))
    ),
    options.value === CUSTOM_SUPPLIER_VALUE
      ? h.div.class("space-y-1 pt-0.5").children(
          h.span
            .class("block text-xs font-medium text-foreground")
            .children(renderRequiredLabel(h, "Nombre del nuevo local")),
          h.div.class("flex items-center gap-2").children(
            Input(h, {
              props: {
                value: options.customValue,
                disabled: options.disabled || options.savingCustom,
              },
              onUpdate: ({ value }) => options.onCustomInput(value),
            })
              .attr("aria-label", "Nombre del nuevo local")
              .attr("aria-required", "true")
              .attr("maxlength", String(MAX_NAME_LEN))
              .attr("placeholder", "Ej: Local de Once")
              .class(
                `${options.controlHeight} min-w-0 flex-1 rounded-xl border border-border ${options.fieldBg} px-3.5 text-base`
              ),
            options.onAddCustom
              ? Button(h, {
                  props: {
                    disabled: options.disabled || options.savingCustom,
                    focusableWhenDisabled: true,
                  },
                  onPress: options.onAddCustom(),
                })
                  .class(
                    `${options.controlHeight} shrink-0 rounded-xl bg-accent px-4 text-sm font-semibold hover:opacity-90`
                  )
                  .children(options.savingCustom ? "Guardando..." : "Agregar")
              : null
          ),
          h.p
            .class("text-xs font-normal text-muted-foreground")
            .children("Queda guardado en la lista para futuros insumos.")
        )
      : null
  );
};

const renderMaterialPhotoField = (
  h: Html.H<AppMessage>,
  options: {
    readonly key: string;
    readonly previewUrl: string | null;
    readonly altText: string;
    readonly disabled: boolean;
    readonly preparing: boolean;
    readonly onPick: (file: File) => AppMessage;
    readonly onRemove: () => AppMessage;
  }
) =>
  h.div.class("space-y-2").children(
    h.span.class("block text-xs font-medium").children("Foto (opcional)"),
    h.div.class("flex flex-wrap items-center gap-3").children(
      options.previewUrl
        ? h.div
            .class(
              "relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-border bg-muted"
            )
            .children(
              h.img
                .attr("src", options.previewUrl)
                .attr("alt", options.altText)
                .class("h-full w-full object-cover"),
              Button(h, {
                props: { disabled: options.disabled || options.preparing },
                onPress: options.onRemove(),
              })
                .attr("aria-label", "Quitar foto del insumo")
                .class(
                  "absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-background/90 text-xs font-bold text-foreground shadow-sm hover:bg-background"
                )
                .children("×")
            )
        : null,
      FileDrop(h, {
        key: options.key,
        props: {
          accept: ["image/*"],
          multiple: false,
          disabled: options.disabled || options.preparing,
        },
        onEmit: {
          Picked: ({ files }) => {
            const [first] = files;
            return first ? options.onPick(first) : undefined;
          },
          Rejected: ({ reason }) =>
            AppMessage.RejectedMaterialPhoto({ reason }),
        },
        view: (drop) =>
          drop.root(h.div.class("inline-block")).children(
            drop
              .trigger(
                h.button.class(
                  "min-h-10 rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold hover:bg-muted disabled:opacity-50"
                )
              )
              .children(
                (() => {
                  if (options.preparing) return "Preparando foto...";
                  return options.previewUrl
                    ? "Cambiar foto"
                    : "Sacar o elegir foto";
                })()
              )
          ),
      }),
      h.span
        .class("text-[11px] text-muted-foreground")
        .children("Formato JPG, PNG o WebP.")
    )
  );

const renderMaterialCostSection = (
  h: Html.H<AppMessage>,
  model: ViewModel,
  unitLabel: string,
  fieldBg: string
) => {
  const f = model.materialForm;
  const previewUnitCost = computeMaterialUnitCostMicros(f);
  const previewQty = parsePositiveDecimal(f.stockQty);
  const showUnitPreview =
    f.costInputMode === "total" &&
    f.packTotalCost.trim().length > 0 &&
    Option.isSome(previewQty) &&
    Option.isSome(previewUnitCost);

  return h.div.class("space-y-1.5 sm:col-span-2").children(
    h.div.class("flex flex-wrap items-center justify-between gap-2").children(
      h.span
        .class("text-xs font-medium")
        .children("¿Cuánto te salió? (en pesos)"),
      h.div
        .class(
          "inline-flex rounded-xl border border-border bg-muted p-0.5 text-xs"
        )
        .children(
          Button(h, {
            props: { disabled: model.busy },
            onPress: AppMessage.SetMaterialCostMode({ mode: "total" }),
          })
            .class(
              `min-h-8 rounded-lg px-2.5 font-semibold ${
                f.costInputMode === "total"
                  ? "bg-surface text-foreground shadow-xs"
                  : "text-muted-foreground"
              }`
            )
            .children("Total que pagaste ($)"),
          Button(h, {
            props: { disabled: model.busy },
            onPress: AppMessage.SetMaterialCostMode({ mode: "unit" }),
          })
            .class(
              `min-h-8 rounded-lg px-2.5 font-semibold ${
                f.costInputMode === "unit"
                  ? "bg-surface text-foreground shadow-xs"
                  : "text-muted-foreground"
              }`
            )
            .children(`Precio por 1 ${unitLabel}`)
        )
    ),
    f.costInputMode === "total"
      ? Input(h, {
          props: { value: f.packTotalCost, disabled: model.busy },
          onUpdate: ({ value }) =>
            AppMessage.UpdatedNewMaterialField({
              field: "packTotalCost",
              value,
            }),
        })
          .attr("type", "number")
          .attr("step", "any")
          .attr("min", "0")
          .attr("placeholder", "Ej: 14000 por la bolsa o tira entera")
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base tabular-nums`
          )
      : Input(h, {
          props: { value: f.unitCost, disabled: model.busy },
          onUpdate: ({ value }) =>
            AppMessage.UpdatedNewMaterialField({
              field: "unitCost",
              value,
            }),
        })
          .attr("type", "number")
          .attr("step", "any")
          .attr("min", "0")
          .attr("placeholder", `Ej: 140 por ${unitLabel}`)
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base tabular-nums`
          ),
    showUnitPreview && Option.isSome(previewUnitCost)
      ? h.p
          .class("text-xs font-medium text-success tabular-nums")
          .children(
            `= ${formatMoneyMicros(previewUnitCost.value)} por ${unitLabel}`
          )
      : null,
    f.costInputMode === "total" &&
      f.packTotalCost.trim().length > 0 &&
      Option.isNone(previewQty)
      ? h.p
          .class("text-[11px] text-muted-foreground")
          .children(
            `Completá «¿Cuánto tenés ahora?» para calcular el costo por ${unitLabel}.`
          )
      : null
  );
};

const renderMaterialCreateForm = (
  h: Html.H<AppMessage>,
  model: ViewModel,
  isInlineDuplicate: boolean
) => {
  const f = model.materialForm;
  const unitLabel = formatUnitShort(f.unit);
  const previewPhotoUrl = f.photo ? f.photo.dataUrl : f.copyPhotoPreviewUrl;
  const fieldBg = isInlineDuplicate ? "bg-surface" : "bg-background";
  const containerClass = isInlineDuplicate
    ? "space-y-4 rounded-xl border border-border bg-muted/40 p-3.5"
    : "space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-xs sm:p-5";

  return h.section.class(containerClass).children(
    h.div.children(
      h.h2
        .class(
          isInlineDuplicate
            ? "text-sm font-semibold"
            : "text-base font-semibold"
        )
        .children(isInlineDuplicate ? "Duplicar insumo" : "Agregar insumo"),
      isInlineDuplicate
        ? h.p
            .class("text-xs text-muted-foreground")
            .children(
              "Cambiá el detalle que necesites y guardalo como insumo nuevo."
            )
        : null
    ),
    h.div.class("grid gap-3.5 sm:grid-cols-2").children(
      h.label.class("block space-y-1 text-xs font-medium").children(
        renderRequiredLabel(h, "¿Qué es?"),
        Input(h, {
          props: { value: f.name, disabled: model.busy },
          onUpdate: ({ value }) =>
            AppMessage.UpdatedNewMaterialField({ field: "name", value }),
        })
          .attr("aria-label", "¿Qué es?")
          .attr("aria-required", "true")
          .attr("maxlength", String(MAX_NAME_LEN))
          .attr("placeholder", "Ej: Perla de río 6 mm")
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base`
          )
      ),
      h.label.class("block space-y-1 text-xs font-medium").children(
        h.span.children("Tipo"),
        h.select
          .attr("aria-label", "Tipo de insumo")
          .prop("value", f.category)
          .on("change", ({ value }) =>
            AppMessage.UpdatedNewMaterialField({ field: "category", value })
          )
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base`
          )
          .children(
            ...renderSelectOptions(
              h,
              MATERIAL_CATEGORIES.map((c) => ({
                value: c,
                label: CATEGORY_LABELS[c],
              })),
              f.category
            )
          )
      ),
      renderSupplierSelectField(h, {
        suppliers: model.workspace.suppliers,
        value: f.supplierName,
        customValue: f.customSupplierName,
        savingCustom: f.savingCustomSupplier,
        disabled: model.busy,
        fieldBg,
        controlHeight: "min-h-11",
        onSelectChange: (value) =>
          AppMessage.UpdatedNewMaterialField({ field: "supplierName", value }),
        onCustomInput: (value) =>
          AppMessage.UpdatedNewMaterialField({
            field: "customSupplierName",
            value,
          }),
        onAddCustom: () => AppMessage.SubmittedNewSupplier(),
      }),
      h.label.class("block space-y-1 text-xs font-medium").children(
        h.span.children("Código del local (opcional)"),
        Input(h, {
          props: { value: f.supplierCode, disabled: model.busy },
          onUpdate: ({ value }) =>
            AppMessage.UpdatedNewMaterialField({
              field: "supplierCode",
              value,
            }),
        })
          .attr("maxlength", String(MAX_CODE_LEN))
          .attr("placeholder", "Ej: PRL-06-BL")
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base`
          )
      ),
      h.label.class("block space-y-1 text-xs font-medium").children(
        renderRequiredLabel(h, "¿Cómo se mide?"),
        h.select
          .attr("aria-label", "¿Cómo se mide?")
          .attr("aria-required", "true")
          .prop("value", f.unit)
          .on("change", ({ value }) =>
            AppMessage.UpdatedNewMaterialField({ field: "unit", value })
          )
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base`
          )
          .children(...renderSelectOptions(h, UNIT_OPTIONS, f.unit))
      ),
      h.label.class("block space-y-1 text-xs font-medium").children(
        h.span.children(`¿Cuánto tenés ahora? (${unitLabel})`),
        Input(h, {
          props: { value: f.stockQty, disabled: model.busy },
          onUpdate: ({ value }) =>
            AppMessage.UpdatedNewMaterialField({ field: "stockQty", value }),
        })
          .attr("type", "number")
          .attr("step", "any")
          .attr("min", "0")
          .attr("placeholder", "Ej: 100")
          .class(
            `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base tabular-nums`
          )
      ),
      renderMaterialCostSection(h, model, unitLabel, fieldBg),
      h.label
        .class("block space-y-1 text-xs font-medium sm:col-span-2")
        .children(
          h.span.children(
            `Marcar stock bajo cuando queden (${unitLabel}, opcional)`
          ),
          Input(h, {
            props: { value: f.lowStockThreshold, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedNewMaterialField({
                field: "lowStockThreshold",
                value,
              }),
          })
            .attr("type", "number")
            .attr("step", "any")
            .attr("min", "0")
            .attr("placeholder", "Ej: 10")
            .class(
              `min-h-11 w-full rounded-xl border border-border ${fieldBg} px-3.5 text-base tabular-nums`
            ),
          h.span
            .class("block text-[11px] font-normal text-muted-foreground")
            .children(
              "Te avisamos en Hacer y en Stock bajo cuando llegues a esta cantidad."
            )
        )
    ),

    renderMaterialPhotoField(h, {
      key: isInlineDuplicate
        ? `dup-material-photo-${f.anchorMaterialId ?? "copy"}`
        : "new-material-photo",
      previewUrl: previewPhotoUrl,
      altText: f.name || "Foto del insumo",
      disabled: model.busy,
      preparing: f.preparingPhoto,
      onPick: (file) => AppMessage.PickedNewMaterialPhoto({ file }),
      onRemove: () => AppMessage.RemovedNewMaterialPhoto(),
    }),

    h.label.class("block space-y-1 text-xs font-medium").children(
      h.span.children("Notas (opcional)"),
      h.textarea
        .attr("rows", "3")
        .attr("maxlength", String(MAX_NOTES_LEN))
        .attr(
          "placeholder",
          "Ej: Color, tamaño, cantidad por tira o detalle del local..."
        )
        .prop("disabled", model.busy)
        .value(f.notes)
        .on("input", ({ value }) =>
          AppMessage.UpdatedNewMaterialField({ field: "notes", value })
        )
        .class(
          `min-h-24 w-full rounded-xl border border-border ${fieldBg} px-3.5 py-2.5 text-base`
        )
    ),

    h.div.class("flex items-center justify-end gap-2").children(
      Button(h, {
        props: { disabled: model.busy },
        onPress:
          isInlineDuplicate && f.anchorMaterialId
            ? AppMessage.DuplicatedMaterial({ materialId: f.anchorMaterialId })
            : AppMessage.ToggledNewMaterialForm(),
      })
        .class(
          "min-h-11 rounded-xl border border-border bg-surface px-4 text-sm font-semibold hover:bg-muted"
        )
        .children("Cancelar"),
      Button(h, {
        props: {
          disabled: model.busy || f.preparingPhoto || f.savingCustomSupplier,
          focusableWhenDisabled: true,
        },
        onPress: AppMessage.SubmittedNewMaterial(),
      })
        .class(
          "min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
        )
        .children(isInlineDuplicate ? "Guardar copia" : "Guardar insumo")
    )
  );
};

const renderMaterialEditPanel = (
  h: Html.H<AppMessage>,
  m: Material,
  model: ViewModel
) => {
  const f = model.materialEditForm;
  const editUnitLabel = formatUnitShort(f.unit);
  let previewPhotoUrl: string | null = null;
  if (f.newPhoto) {
    previewPhotoUrl = f.newPhoto.dataUrl;
  } else if (!f.removeExistingPhoto) {
    previewPhotoUrl = f.existingPhotoUrl;
  }

  return h.div
    .class(
      "space-y-3.5 rounded-xl border border-border bg-muted/40 p-3.5 text-xs"
    )
    .children(
      h.p.class("text-sm font-semibold").children("Editar insumo"),
      h.div.class("grid gap-3 sm:grid-cols-2").children(
        h.label.class("block space-y-1 font-medium").children(
          renderRequiredLabel(h, "¿Qué es?"),
          Input(h, {
            props: { value: f.name, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedEditMaterialField({ field: "name", value }),
          })
            .attr("aria-label", "¿Qué es?")
            .attr("aria-required", "true")
            .attr("maxlength", String(MAX_NAME_LEN))
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
            )
        ),
        h.label.class("block space-y-1 font-medium").children(
          h.span.children("Tipo"),
          h.select
            .attr("aria-label", "Tipo de insumo")
            .prop("value", f.category)
            .on("change", ({ value }) =>
              AppMessage.UpdatedEditMaterialField({ field: "category", value })
            )
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
            )
            .children(
              ...renderSelectOptions(
                h,
                MATERIAL_CATEGORIES.map((c) => ({
                  value: c,
                  label: CATEGORY_LABELS[c],
                })),
                f.category
              )
            )
        ),
        renderSupplierSelectField(h, {
          suppliers: model.workspace.suppliers,
          value: f.supplierName,
          customValue: f.customSupplierName,
          savingCustom: false,
          disabled: model.busy,
          fieldBg: "bg-surface",
          controlHeight: "min-h-10",
          onSelectChange: (value) =>
            AppMessage.UpdatedEditMaterialField({
              field: "supplierName",
              value,
            }),
          onCustomInput: (value) =>
            AppMessage.UpdatedEditMaterialField({
              field: "customSupplierName",
              value,
            }),
        }),
        h.label.class("block space-y-1 font-medium").children(
          h.span.children("Código del local (opcional)"),
          Input(h, {
            props: { value: f.supplierCode, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedEditMaterialField({
                field: "supplierCode",
                value,
              }),
          })
            .attr("maxlength", String(MAX_CODE_LEN))
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
            )
        ),
        h.label.class("block space-y-1 font-medium").children(
          renderRequiredLabel(h, "¿Cómo se mide?"),
          h.select
            .attr("aria-label", "¿Cómo se mide?")
            .attr("aria-required", "true")
            .prop("value", f.unit)
            .on("change", ({ value }) =>
              AppMessage.UpdatedEditMaterialField({ field: "unit", value })
            )
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
            )
            .children(...renderSelectOptions(h, UNIT_OPTIONS, f.unit))
        ),
        h.label.class("block space-y-1 font-medium").children(
          h.span.children(`Precio por 1 ${editUnitLabel} ($)`),
          Input(h, {
            props: { value: f.unitCost, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedEditMaterialField({ field: "unitCost", value }),
          })
            .attr("type", "number")
            .attr("step", "any")
            .attr("min", "0")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base tabular-nums"
            )
        ),
        h.label.class("block space-y-1 font-medium sm:col-span-2").children(
          h.span.children(
            `Marcar stock bajo cuando queden (${editUnitLabel}, opcional)`
          ),
          Input(h, {
            props: { value: f.lowStockThreshold, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedEditMaterialField({
                field: "lowStockThreshold",
                value,
              }),
          })
            .attr("type", "number")
            .attr("step", "any")
            .attr("min", "0")
            .attr("placeholder", "Ej: 10")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base tabular-nums"
            ),
          h.span
            .class("block text-[11px] font-normal text-muted-foreground")
            .children(
              "Te avisamos en Hacer y en Stock bajo cuando llegues a esta cantidad."
            )
        )
      ),
      renderMaterialPhotoField(h, {
        key: `edit-material-photo-${m.id}`,
        previewUrl: previewPhotoUrl,
        altText: f.name || m.name,
        disabled: model.busy,
        preparing: f.preparingPhoto,
        onPick: (file) => AppMessage.PickedEditMaterialPhoto({ file }),
        onRemove: () => AppMessage.RemovedEditMaterialPhoto(),
      }),
      h.label.class("block space-y-1 font-medium").children(
        h.span.children("Notas (opcional)"),
        h.textarea
          .attr("rows", "3")
          .attr("maxlength", String(MAX_NOTES_LEN))
          .attr(
            "placeholder",
            "Ej: Color, tamaño, cantidad por tira o detalle del local..."
          )
          .prop("disabled", model.busy)
          .value(f.notes)
          .on("input", ({ value }) =>
            AppMessage.UpdatedEditMaterialField({ field: "notes", value })
          )
          .class(
            "min-h-24 w-full rounded-xl border border-border bg-surface px-3 py-2 text-base"
          )
      ),
      h.div.class("flex justify-end gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ClosedMaterialEditor(),
        })
          .class(
            "min-h-10 rounded-xl border border-border bg-surface px-4 text-xs font-semibold hover:bg-muted"
          )
          .children("Cancelar"),
        Button(h, {
          props: {
            disabled: model.busy || f.preparingPhoto,
            focusableWhenDisabled: true,
          },
          onPress: AppMessage.SubmittedEditMaterial(),
        })
          .class(
            "min-h-10 rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          )
          .children("Guardar cambios")
      )
    );
};

const renderPurchasePanel = (
  h: Html.H<AppMessage>,
  unitLabel: string,
  model: ViewModel
) => {
  const purchaseQty = parsePositiveDecimal(model.purchaseForm.quantity);
  const purchaseTotal = parsePositiveDecimal(model.purchaseForm.totalCost);
  const purchaseUnitCostPreview =
    Option.isSome(purchaseQty) && Option.isSome(purchaseTotal)
      ? formatMoneyMicros(toCostMicros(purchaseTotal.value / purchaseQty.value))
      : null;

  return h.div
    .class(
      "space-y-3 rounded-xl border border-border bg-muted/50 p-3.5 text-xs"
    )
    .children(
      h.p.class("text-sm font-semibold").children("Compré más de este insumo"),
      h.div.class("grid gap-2.5 sm:grid-cols-3").children(
        h.label.class("block space-y-1").children(
          renderRequiredLabel(h, `¿Cuántos (${unitLabel})?`),
          Input(h, {
            props: { value: model.purchaseForm.quantity, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedPurchaseField({ field: "quantity", value }),
          })
            .attr("aria-label", `¿Cuántos (${unitLabel})?`)
            .attr("aria-required", "true")
            .attr("type", "number")
            .attr("step", "any")
            .attr("min", "0")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base tabular-nums"
            )
        ),
        h.label.class("block space-y-1").children(
          renderRequiredLabel(h, "Total que pagaste ($)"),
          Input(h, {
            props: {
              value: model.purchaseForm.totalCost,
              disabled: model.busy,
            },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedPurchaseField({ field: "totalCost", value }),
          })
            .attr("aria-label", "Total que pagaste ($)")
            .attr("aria-required", "true")
            .attr("type", "number")
            .attr("step", "any")
            .attr("min", "0")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base tabular-nums"
            )
        ),
        h.label.class("block space-y-1").children(
          h.span.children("Nota (opcional)"),
          Input(h, {
            props: { value: model.purchaseForm.notes, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedPurchaseField({ field: "notes", value }),
          })
            .attr("maxlength", String(MAX_NOTES_LEN))
            .attr("placeholder", "Ej: Boleta o detalle del local")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
            )
        )
      ),
      purchaseUnitCostPreview
        ? h.p
            .class("text-xs font-medium text-success tabular-nums")
            .children(`= ${purchaseUnitCostPreview} por ${unitLabel}`)
        : null,
      Button(h, {
        props: { disabled: model.busy, focusableWhenDisabled: true },
        onPress: AppMessage.SubmittedPurchase(),
      })
        .class(
          "min-h-10 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
        )
        .children("Guardar compra")
    );
};

const renderAdjustmentPanel = (
  h: Html.H<AppMessage>,
  unitLabel: string,
  model: ViewModel
) =>
  h.div
    .class(
      "space-y-3 rounded-xl border border-border bg-muted/50 p-3.5 text-xs"
    )
    .children(
      h.p.class("text-sm font-semibold").children("Corregir stock"),
      h.div.class("grid grid-cols-2 gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.SetAdjustmentDirection({ direction: "add" }),
        })
          .class(
            `min-h-10 rounded-xl border px-3 text-xs font-semibold ${
              model.adjustmentForm.direction === "add"
                ? "border-success bg-success/15 text-success"
                : "border-border bg-surface text-muted-foreground"
            }`
          )
          .children("+ Sumar al stock"),
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.SetAdjustmentDirection({
            direction: "remove",
          }),
        })
          .class(
            `min-h-10 rounded-xl border px-3 text-xs font-semibold ${
              model.adjustmentForm.direction === "remove"
                ? "border-danger bg-danger/15 text-danger"
                : "border-border bg-surface text-muted-foreground"
            }`
          )
          .children("− Restar del stock")
      ),
      h.div.class("grid gap-2.5 sm:grid-cols-2").children(
        h.label.class("block space-y-1").children(
          renderRequiredLabel(h, `Cantidad (${unitLabel})`),
          Input(h, {
            props: { value: model.adjustmentForm.amount, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedAdjustmentField({ field: "amount", value }),
          })
            .attr("aria-label", `Cantidad (${unitLabel})`)
            .attr("aria-required", "true")
            .attr("type", "number")
            .attr("step", "any")
            .attr("min", "0")
            .attr("placeholder", "Ej: 5")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base tabular-nums"
            )
        ),
        h.label.class("block space-y-1").children(
          h.span.children("Nota (opcional)"),
          Input(h, {
            props: { value: model.adjustmentForm.notes, disabled: model.busy },
            onUpdate: ({ value }) =>
              AppMessage.UpdatedAdjustmentField({ field: "notes", value }),
          })
            .attr("maxlength", String(MAX_NOTES_LEN))
            .attr("placeholder", "Ej: Se cayó al piso o conteo")
            .class(
              "min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-base"
            )
        )
      ),
      Button(h, {
        props: { disabled: model.busy, focusableWhenDisabled: true },
        onPress: AppMessage.SubmittedAdjustment(),
      })
        .class(
          "min-h-10 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
        )
        .children("Guardar corrección")
    );

const renderHistoryPanel = (
  h: Html.H<AppMessage>,
  m: Material,
  unitLabel: string,
  model: ViewModel
) =>
  h.div
    .class(
      "space-y-3 rounded-xl border border-border bg-background p-3.5 text-xs"
    )
    .children(
      h.div
        .class("space-y-1.5")
        .children(
          h.p.class("font-semibold").children("Precios anteriores"),
          model.expandedPriceHistory.length === 0
            ? h.p
                .class("text-muted-foreground")
                .children("Todavía no registraste compras nuevas.")
            : h.ul
                .class("space-y-1")
                .children(
                  ...model.expandedPriceHistory.map((ph) =>
                    h.li
                      .class(
                        "flex items-center justify-between gap-2 tabular-nums"
                      )
                      .children(
                        h.span.children(
                          `${ph.recordedAt.slice(0, 10)} · ${ph.supplierName} (+${formatQtyWithUnit(ph.quantityMillis, m.unit)})`
                        ),
                        h.span
                          .class("font-semibold")
                          .children(
                            `${formatMoneyMicros(ph.previousUnitCostMicros)} → ${formatMoneyMicros(ph.newUnitCostMicros)} / ${unitLabel}`
                          )
                      )
                  )
                )
        ),
      h.div
        .class("space-y-1.5")
        .children(
          h.p.class("font-semibold").children("Movimientos recientes"),
          model.expandedMovements.length === 0
            ? h.p
                .class("text-muted-foreground")
                .children("Todavía no hay movimientos.")
            : h.ul
                .class("space-y-1")
                .children(
                  ...model.expandedMovements
                    .slice(0, 12)
                    .map((mv) =>
                      h.li
                        .class(
                          "flex items-center justify-between gap-2 tabular-nums"
                        )
                        .children(
                          h.span.children(
                            `${mv.createdAt.slice(0, 10)} · ${MOVEMENT_LABELS[mv.kind]}${mv.notes ? ` (${mv.notes})` : ""}`
                          ),
                          h.span
                            .class(
                              `font-semibold ${mv.deltaQtyMillis < 0 ? "text-danger" : "text-success"}`
                            )
                            .children(
                              `${mv.deltaQtyMillis > 0 ? "+" : ""}${formatQtyWithUnit(mv.deltaQtyMillis, m.unit)} → ${formatQtyWithUnit(mv.balanceAfterMillis, m.unit)}`
                            )
                        )
                    )
                )
        )
    );

const formatMaterialMeta = (m: Material, mode: MaterialGroupMode): string => {
  const code = m.supplierCode.trim();
  const formattedCode = code.length > 0 ? `#${code}` : "";
  if (mode === "supplier") {
    return [CATEGORY_LABELS[m.category], formattedCode]
      .filter((part) => part.length > 0)
      .join(" · ");
  }
  const supplier = m.supplierName.trim();
  const parts = [supplier, formattedCode].filter((part) => part.length > 0);
  if (parts.length > 0) return parts.join(" · ");
  return CATEGORY_LABELS[m.category];
};

const renderDeleteMaterialPanel = (
  h: Html.H<AppMessage>,
  m: Material,
  usedBy: ReadonlyArray<DesignWithRecipe>,
  model: ViewModel
) => {
  if (usedBy.length === 0) {
    return h.div
      .class(
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-3 text-xs"
      )
      .children(
        h.p
          .class("font-medium text-danger")
          .children(`¿Seguro que querés eliminar «${m.name}»?`),
        h.div.class("flex items-center gap-2").children(
          Button(h, {
            props: { disabled: model.busy },
            onPress: AppMessage.CancelledDeleteMaterial(),
          })
            .class(
              "min-h-9 rounded-lg border border-border bg-surface px-3 font-semibold text-foreground hover:bg-muted"
            )
            .children("Mantener insumo"),
          Button(h, {
            props: { disabled: model.busy },
            onPress: AppMessage.ConfirmedDeleteMaterial({
              materialId: m.id,
            }),
          })
            .class(
              "min-h-9 rounded-lg bg-danger px-3.5 font-semibold text-white hover:opacity-95"
            )
            .children("Sí, eliminar")
        )
      );
  }

  const candidateMaterials = model.workspace.materials.filter(
    (entry) => entry.id !== m.id
  );
  const firstDesignName = usedBy[0]?.design.name ?? "";
  const usedByLabel =
    usedBy.length === 1 ? `«${firstDesignName}»` : `${usedBy.length} modelos`;
  const usedByPronoun = usedBy.length === 1 ? "ese modelo" : "esos modelos";

  if (candidateMaterials.length === 0) {
    return h.div
      .class(
        "space-y-3 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-3 text-xs"
      )
      .children(
        h.p
          .class("font-medium text-danger")
          .children(
            `«${m.name}» se usa en ${usedByLabel}. Primero agregá el insumo nuevo en Insumos para poder reemplazarlo y eliminarlo.`
          ),
        h.div.class("flex justify-end").children(
          Button(h, {
            props: { disabled: model.busy },
            onPress: AppMessage.CancelledDeleteMaterial(),
          })
            .class(
              "min-h-9 rounded-lg border border-border bg-surface px-3 font-semibold text-foreground hover:bg-muted"
            )
            .children("Entendido")
        )
      );
  }

  const deleteForm = model.materialDeleteForm;
  const candidatesById = new Map(
    candidateMaterials.map((entry) => [entry.id, entry])
  );
  const selectedReplacement =
    deleteForm.replacementMaterialId.length > 0
      ? (candidatesById.get(deleteForm.replacementMaterialId) ?? null)
      : null;
  const allItems = candidateMaterials.map((entry) => ({
    value: entry.id,
    label: formatMaterialOptionLabel(entry),
  }));
  const filteredItems = filterRecipeMaterials(
    candidateMaterials,
    deleteForm.replacementMaterialQuery
  ).map((entry) => ({
    value: entry.id,
    label: formatMaterialOptionLabel(entry),
  }));
  const sameUnit =
    selectedReplacement !== null && selectedReplacement.unit === m.unit;
  const overlappingEntries = selectedReplacement
    ? usedBy.filter((entry) =>
        entry.recipe.some((line) => line.materialId === selectedReplacement.id)
      )
    : [];
  const overlapNames = overlappingEntries
    .map((entry) => `«${entry.design.name}»`)
    .join(", ");
  const overlapVerb = overlappingEntries.length === 1 ? "ya usa" : "ya usan";

  return h.div
    .class(
      "space-y-3 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-3 text-xs"
    )
    .children(
      h.p
        .class("font-medium text-danger")
        .children(
          `«${m.name}» se usa en ${usedByLabel}. Elegí el insumo que lo va a reemplazar en ${usedByPronoun} para poder eliminarlo.`
        ),
      h.div.class("space-y-1").children(
        h.span
          .class("block text-xs font-medium text-foreground")
          .children(renderRequiredLabel(h, "Insumo de reemplazo")),
        Combobox(h, {
          key: `delete-replace-combobox-${m.id}`,
          props: {
            open: deleteForm.replacementPickerOpen,
            value:
              deleteForm.replacementMaterialId === ""
                ? null
                : deleteForm.replacementMaterialId,
            inputValue: deleteForm.replacementMaterialQuery,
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
            placeholder: "Buscá el insumo nuevo...",
            dismissLabel: "Cerrar lista de insumos de reemplazo",
          },
          onEmit: {
            RequestedOpen: () =>
              AppMessage.ToggledDeleteReplacementPicker({ open: true }),
            RequestedClose: () =>
              AppMessage.ToggledDeleteReplacementPicker({ open: false }),
            Picked: ({ value }) =>
              AppMessage.PickedDeleteReplacementMaterial({
                materialId:
                  typeof value === "string" && value.length > 0
                    ? Option.some(value)
                    : Option.none(),
              }),
            RequestedInputValue: ({ inputValue, reason }) =>
              AppMessage.UpdatedDeleteReplacementQuery({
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
            h.div.class("w-full").children(
              combobox
                .inputGroup(
                  h.div.class(
                    "flex min-h-10 w-full items-center gap-1.5 rounded-xl border border-border bg-surface pl-2.5 pr-1 text-foreground transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 data-[popup-open]:border-primary"
                  )
                )
                .children(
                  makeSearchIcon(h, "h-4 w-4 shrink-0 text-muted-foreground"),
                  combobox.input(
                    h.input
                      .attr("aria-label", "Insumo de reemplazo")
                      .attr("aria-required", "true")
                      .class(
                        "min-h-10 min-w-0 flex-1 bg-transparent py-1.5 text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
                      )
                  ),
                  deleteForm.replacementMaterialQuery.length > 0 ||
                    deleteForm.replacementMaterialId.length > 0
                    ? combobox
                        .clear({
                          element: h.button
                            .attr("aria-label", "Limpiar insumo de reemplazo")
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
                          "Abrir lista de insumos de reemplazo"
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
                        .children("No encontramos insumos con ese texto."),
                      combobox
                        .list(
                          h.div.class(
                            "max-h-[min(15rem,calc(var(--available-height,15rem)-0.5rem))] divide-y divide-border/60 overflow-y-auto overscroll-contain"
                          )
                        )
                        .children(
                          ...combobox.items.map(({ value }) => {
                            const mat = candidatesById.get(value);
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
                                combobox
                                  .itemIndicator({
                                    element: h.span.class(
                                      "shrink-0 text-xs font-semibold text-primary"
                                    ),
                                    value,
                                  })
                                  ?.children("✓")
                              );
                          })
                        )
                    )
                )
            ),
        })
      ),
      selectedReplacement && sameUnit
        ? h.div
            .class("space-y-1 text-foreground")
            .children(
              h.p.children(
                usedBy.length === 1
                  ? "Vamos a mantener la cantidad actual en ese modelo."
                  : `Vamos a mantener las cantidades actuales en los ${usedBy.length} modelos.`
              ),
              overlappingEntries.length > 0
                ? h.p
                    .class("font-medium")
                    .children(
                      `${overlapNames} ${overlapVerb} «${selectedReplacement.name}»: las cantidades se van a sumar.`
                    )
                : null
            )
        : null,
      selectedReplacement && !sameUnit
        ? h.div.class("space-y-2 text-foreground").children(
            h.p
              .class("font-medium")
              .children(
                renderRequiredLabel(
                  h,
                  `Como cambia la unidad (${formatUnitShort(m.unit)} → ${formatUnitShort(selectedReplacement.unit)}), indicá cuánto de «${selectedReplacement.name}» lleva cada modelo`
                )
              ),
            ...usedBy.map((entry) => {
              const oldLine = entry.recipe.find(
                (line) => line.materialId === m.id
              );
              const existingTargetLine = entry.recipe.find(
                (line) => line.materialId === selectedReplacement.id
              );
              const beforeText = oldLine
                ? `Antes: ${formatQtyWithUnit(oldLine.qtyPerUnitMillis, m.unit)}`
                : "";
              const overlapText = existingTargetLine
                ? ` · Ya usa ${formatQtyWithUnit(existingTargetLine.qtyPerUnitMillis, selectedReplacement.unit)} (se suma)`
                : "";
              return h.div
                .key(entry.design.id)
                .class(
                  "flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2"
                )
                .children(
                  h.div
                    .class("min-w-0 flex-1")
                    .children(
                      h.p
                        .class("truncate text-sm font-medium")
                        .children(entry.design.name),
                      h.p
                        .class("text-[11px] text-muted-foreground tabular-nums")
                        .children(`${beforeText}${overlapText}`)
                    ),
                  h.div.class("flex shrink-0 items-center gap-1.5").children(
                    Input(h, {
                      props: {
                        value:
                          deleteForm.designQuantities[entry.design.id] ?? "",
                        disabled: model.busy,
                      },
                      onUpdate: ({ value }) =>
                        AppMessage.UpdatedDeleteReplacementDesignQty({
                          designId: entry.design.id,
                          value,
                        }),
                    })
                      .attr(
                        "aria-label",
                        `Cantidad de ${selectedReplacement.name} para ${entry.design.name}`
                      )
                      .attr("aria-required", "true")
                      .attr("type", "number")
                      .attr("step", "any")
                      .attr("min", "0")
                      .attr("placeholder", "Ej: 1")
                      .class(
                        "min-h-10 w-24 rounded-lg border border-border bg-background px-2 text-center text-base tabular-nums"
                      ),
                    h.span
                      .class("text-[11px] text-muted-foreground")
                      .children(formatUnitShort(selectedReplacement.unit))
                  )
                );
            })
          )
        : null,
      h.div.class("flex items-center justify-end gap-2").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.CancelledDeleteMaterial(),
        })
          .class(
            "min-h-9 rounded-lg border border-border bg-surface px-3 font-semibold text-foreground hover:bg-muted"
          )
          .children("Mantener insumo"),
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ConfirmedReplaceAndDeleteMaterial(),
        })
          .class(
            "min-h-9 rounded-lg bg-danger px-3.5 font-semibold text-white hover:opacity-95"
          )
          .children("Reemplazar y eliminar")
      )
    );
};

const renderMaterialActionsDrawer = (
  h: Html.H<AppMessage>,
  m: Material,
  usedBy: ReadonlyArray<DesignWithRecipe>,
  model: ViewModel,
  unitLabel: string,
  stockText: string
) => {
  const isPurchasing = model.purchaseForm.materialId === m.id;
  const isAdjusting = model.adjustmentForm.materialId === m.id;
  const isEditing = model.materialEditForm.materialId === m.id;
  const isDuplicating =
    model.materialForm.open && model.materialForm.anchorMaterialId === m.id;
  const isConfirmingDelete = model.materialDeleteForm.materialId === m.id;
  const isHistoryOpen = model.expandedHistoryMaterialId === m.id;

  return h.div.class(`${ds.card.inset} space-y-3 p-3`).children(
    h.p
      .class("text-[11px] text-muted-foreground tabular-nums")
      .children(
        `Stock actual: ${stockText} · Aviso bajo: ${formatQtyWithUnit(m.lowStockThresholdMillis, m.unit)} · ${CATEGORY_LABELS[m.category]}`
      ),

    h.div.class("flex flex-wrap gap-2").children(
      Button(h, {
        props: { disabled: model.busy },
        onPress: isPurchasing
          ? AppMessage.ClosedPurchaseForm()
          : AppMessage.OpenedPurchaseForm({
              materialId: m.id,
              supplierName: m.supplierName,
            }),
      })
        .class(ds.btn.primaryPill)
        .children(isPurchasing ? "Cerrar" : "+ Compré más"),

      Button(h, {
        props: { disabled: model.busy },
        onPress: isAdjusting
          ? AppMessage.ClosedAdjustmentForm()
          : AppMessage.OpenedAdjustmentForm({ materialId: m.id }),
      })
        .class(ds.btn.secondary)
        .children(isAdjusting ? "Cerrar" : "Corregir stock"),

      Button(h, {
        props: { disabled: model.busy },
        onPress: isEditing
          ? AppMessage.ClosedMaterialEditor()
          : AppMessage.OpenedMaterialEditor({ materialId: m.id }),
      })
        .class(ds.btn.secondary)
        .children(isEditing ? "Cerrar" : "Editar"),

      Button(h, {
        props: { disabled: model.busy },
        onPress: AppMessage.DuplicatedMaterial({ materialId: m.id }),
      })
        .class(ds.btn.secondary)
        .children(isDuplicating ? "Cerrar" : "Duplicar"),

      Button(h, {
        props: { disabled: model.busy },
        onPress: AppMessage.RequestedToggleHistory({
          materialId: m.id,
        }),
      })
        .class(ds.btn.secondary)
        .children(isHistoryOpen ? "Ocultar historial" : "Historial"),

      Button(h, {
        props: { disabled: model.busy },
        onPress: AppMessage.RequestedConfirmDeleteMaterial({
          materialId: m.id,
        }),
      })
        .class(ds.btn.danger)
        .children("Eliminar")
    ),

    isConfirmingDelete ? renderDeleteMaterialPanel(h, m, usedBy, model) : null,

    isPurchasing ? renderPurchasePanel(h, unitLabel, model) : null,
    isAdjusting ? renderAdjustmentPanel(h, unitLabel, model) : null,
    isEditing ? renderMaterialEditPanel(h, m, model) : null,
    isDuplicating ? renderMaterialCreateForm(h, model, true) : null,
    isHistoryOpen ? renderHistoryPanel(h, m, unitLabel, model) : null
  );
};

const hasOpenMaterialSubpanel = (m: Material, model: ViewModel): boolean =>
  model.purchaseForm.materialId === m.id ||
  model.adjustmentForm.materialId === m.id ||
  model.materialEditForm.materialId === m.id ||
  (model.materialForm.open && model.materialForm.anchorMaterialId === m.id) ||
  model.materialDeleteForm.materialId === m.id ||
  model.expandedHistoryMaterialId === m.id;

const renderMaterialRow = (
  h: Html.H<AppMessage>,
  m: Material,
  model: ViewModel
) => {
  const isLow = isMaterialLowStock(m);
  const isActionsOpen =
    (Option.isSome(model.expandedMaterialActionsId) &&
      model.expandedMaterialActionsId.value === m.id) ||
    hasOpenMaterialSubpanel(m, model);

  const unitLabel = formatUnitShort(m.unit);
  const metaLine = formatMaterialMeta(
    m,
    model.linkedMaterial ? "category" : model.materialGroupMode
  );
  const stockText = formatQtyWithUnit(m.stockQtyMillis, m.unit);
  const priceText = `${formatMoneyMicros(m.currentUnitCostMicros)}/${unitLabel}`;

  const usedBy = isActionsOpen
    ? model.workspace.designs.filter((entry) =>
        entry.recipe.some((line) => line.materialId === m.id)
      )
    : [];
  return h.article
    .key(m.id)
    .class("space-y-2 px-3.5 py-2")
    .children(
      Button(h, {
        props: { disabled: model.busy },
        onPress: AppMessage.ToggledMaterialActions({ materialId: m.id }),
      })
        .attr("aria-expanded", isActionsOpen ? "true" : "false")
        .attr("aria-label", `${m.name} · ${stockText}`)
        .class("flex min-h-12 w-full items-center gap-3 text-left")
        .children(
          m.photoUrl
            ? h.img
                .attr("src", m.photoUrl)
                .attr("alt", "")
                .class("size-10 shrink-0 rounded-xl object-cover")
            : makeMaterialsIcon(h, "size-5 shrink-0 text-muted-foreground"),
          h.span
            .class("min-w-0 flex-1")
            .children(
              h.span
                .class("block text-sm font-semibold break-words")
                .children(m.name),
              h.span
                .class("block truncate text-xs text-muted-foreground")
                .children(metaLine)
            ),
          h.span
            .class(isLow ? ds.badge.low : "text-xs font-semibold")
            .children(stockText),
          makeChevronDownIcon(h, isActionsOpen ? "size-4 rotate-180" : "size-4")
        ),
      isActionsOpen
        ? h.p
            .class("text-xs whitespace-pre-wrap text-muted-foreground")
            .children(priceText + (m.notes.trim() ? ` · ${m.notes}` : ""))
        : null,
      isActionsOpen
        ? renderMaterialActionsDrawer(h, m, usedBy, model, unitLabel, stockText)
        : null,
      usedBy.length
        ? h.div.class("space-y-1").children(
            h.h3.class("text-xs font-semibold").children("Se usa en"),
            ...usedBy.map(({ design }) =>
              Button(h, {
                props: { disabled: model.busy },
                onPress: AppMessage.LinkedDesign({ designId: design.id }),
              })
                .class(`${ds.btn.link} min-h-11 w-full`)
                .children(`${design.name} ›`)
            )
          )
        : null
    );
};

const renderMaterialGroupCard = (
  h: Html.H<AppMessage>,
  group: MaterialGroup,
  index: number,
  model: ViewModel
) => {
  const isOpen = isMaterialGroupExpanded({
    mode: model.materialGroupMode,
    groupKey: group.key,
    index,
    lowOnly: model.lowOnly,
    searchQuery: model.materialSearch,
    openOverrides: model.materialGroupOpen,
    expandedMaterialId: model.expandedMaterialActionsId,
    items: group.items,
  });
  const stateKey = materialGroupStateKey(model.materialGroupMode, group.key);
  const lowBadgeLabel =
    group.lowStockCount === 1 ? "1 bajo" : `${group.lowStockCount} bajos`;
  const showLowBadge = group.lowStockCount > 0 && !model.lowOnly;

  return h.section
    .key(stateKey)
    .class(`${ds.card.base} overflow-hidden`)
    .children(
      Button(h, {
        props: { disabled: false },
        onPress: AppMessage.ToggledMaterialGroup({
          key: stateKey,
          currentlyOpen: isOpen,
        }),
      })
        .attr("aria-expanded", isOpen ? "true" : "false")
        .class(
          "flex min-h-12 w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-muted/40"
        )
        .children(
          h.span
            .class("truncate text-sm font-semibold text-foreground")
            .children(group.label),
          h.div
            .class("flex shrink-0 items-center gap-2")
            .children(
              h.span.class(ds.badge.count).children(String(group.items.length)),
              showLowBadge
                ? h.span.class(ds.badge.low).children(lowBadgeLabel)
                : null,
              h.span
                .class("text-muted-foreground")
                .children(
                  isOpen
                    ? makeChevronDownIcon(h, "h-4 w-4")
                    : makeChevronRightIcon(h, "h-4 w-4")
                )
            )
        ),

      isOpen
        ? h.div
            .class("divide-y divide-border border-t border-border")
            .children(...group.items.map((m) => renderMaterialRow(h, m, model)))
        : null
    );
};

export function renderMaterialsView(h: Html.H<AppMessage>, model: ViewModel) {
  if (model.batchPlanOpen) return renderShoppingList(h, model);
  if (model.linkedMaterial && Option.isSome(model.expandedMaterialActionsId)) {
    const id = model.expandedMaterialActionsId.value;
    const material = model.workspace.materials.find((m) => m.id === id);
    if (material)
      return h.section.class("space-y-3").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ToggledMaterialActions({ materialId: id }),
        })
          .class(`${ds.btn.link} min-h-11`)
          .children("‹ Todos los insumos"),
        h.div
          .class(ds.card.base)
          .children(renderMaterialRow(h, material, model))
      );
  }
  const totalLowStock = countLowStockMaterials(model.workspace.materials);
  const filtered = filterMaterials(
    model.workspace.materials,
    model.materialSearch,
    model.lowOnly
  );
  const groups = groupMaterials(
    filtered,
    model.materialGroupMode,
    model.workspace.suppliers
  );

  const isTopNewFormOpen =
    model.materialForm.open && model.materialForm.anchorMaterialId === null;

  const lowStockTabLabel =
    totalLowStock > 0 ? `Stock bajo (${totalLowStock})` : "Stock bajo";

  const segmentTabs: ReadonlyArray<{
    readonly mode: MaterialGroupMode;
    readonly label: string;
  }> = [
    { mode: "category", label: "Por tipo" },
    { mode: "supplier", label: "Por local" },
  ];

  const hasSearch = model.materialSearch.trim().length > 0;
  const emptyMessage = (() => {
    if (model.workspace.materials.length === 0) {
      return "Todavía no cargaste insumos. Agregá tu primera cadena, perla o broche para empezar.";
    }
    if (model.lowOnly && !hasSearch) {
      return "No tenés insumos con stock bajo en este momento.";
    }
    if (model.lowOnly && hasSearch) {
      return "No encontramos insumos con stock bajo para esa búsqueda.";
    }
    return "No encontramos insumos con esa búsqueda. Probá buscar por nombre, local o código.";
  })();

  return h.div.class("space-y-4").children(
    h.div.class("flex items-center justify-between gap-3").children(
      h.h1
        .class("text-xl font-semibold tracking-tight text-foreground")
        .children("Insumos"),
      h.div.class("flex items-center gap-3").children(
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ToggledBatchPlanner(),
        })
          .class(`${ds.btn.link} min-h-11`)
          .children("Lista de compras"),
        Button(h, {
          props: { disabled: model.busy },
          onPress: AppMessage.ToggledNewMaterialForm(),
        })
          .class(ds.btn.primaryPill)
          .children(isTopNewFormOpen ? "Cerrar" : "+ Agregar")
      )
    ),

    isTopNewFormOpen ? renderMaterialCreateForm(h, model, false) : null,

    renderSearchField(h, {
      value: model.materialSearch,
      placeholder: "Buscar insumo...",
      ariaLabel: "Buscar insumo",
      onUpdate: (value) => AppMessage.UpdatedMaterialSearch({ value }),
    }),

    h.div.class(ds.segmented.track2).children(
      ...[false, true].map((low) =>
        Button(h, {
          props: { disabled: false },
          onPress: AppMessage.SetLowOnly({ low }),
        })
          .attr("aria-pressed", low === model.lowOnly ? "true" : "false")
          .class(ds.segmented.item(low === model.lowOnly))
          .children(low ? lowStockTabLabel : "Todos")
      )
    ),
    h.div
      .attr("role", "tablist")
      .attr("aria-label", "Agrupar insumos")
      .class("flex items-center gap-2 text-xs text-muted-foreground")
      .children(
        h.span.children("Agrupar"),
        ...segmentTabs.map((tab) => {
          const active = model.materialGroupMode === tab.mode;
          return Button(h, {
            props: { disabled: false },
            onPress: AppMessage.SetMaterialGroupMode({ mode: tab.mode }),
          })
            .attr("role", "tab")
            .attr("aria-selected", active ? "true" : "false")
            .class(
              active
                ? "min-h-10 rounded-full bg-accent px-3 font-semibold text-primary-text"
                : "min-h-10 px-3"
            )
            .children(tab.label);
        })
      ),

    groups.length === 0
      ? h.div.class(ds.card.empty).children(
          h.p.class("text-sm text-muted-foreground").children(emptyMessage),
          model.workspace.materials.length === 0 && !isTopNewFormOpen
            ? Button(h, {
                props: { disabled: model.busy },
                onPress: AppMessage.ToggledNewMaterialForm(),
              })
                .class(ds.btn.primaryBlock)
                .children("+ Cargar primer insumo")
            : null,
          model.workspace.materials.length > 0 && (hasSearch || model.lowOnly)
            ? h.div.class("flex flex-wrap justify-center gap-2").children(
                hasSearch
                  ? Button(h, {
                      props: { disabled: false },
                      onPress: AppMessage.UpdatedMaterialSearch({ value: "" }),
                    })
                      .class(ds.btn.secondary)
                      .children("Limpiar búsqueda")
                  : null,
                model.lowOnly
                  ? Button(h, {
                      props: { disabled: false },
                      onPress: AppMessage.SetLowOnly({ low: false }),
                    })
                      .class(ds.btn.soft)
                      .children("Ver todos los insumos")
                  : null
              )
            : null
        )
      : h.div
          .class("space-y-3")
          .children(
            ...groups.map((group, index) =>
              renderMaterialGroupCard(h, group, index, model)
            )
          )
  );
}
