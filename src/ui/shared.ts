import type { Html } from "@effect/ui/html";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

export const renderSelectOptions = <M>(
  h: Html.H<M>,
  options: ReadonlyArray<SelectOption>,
  selectedValue: string
) =>
  options.map((opt) => {
    const base = h.option.attr("value", opt.value);
    return (
      opt.value === selectedValue ? base.attr("selected", "") : base
    ).children(opt.label);
  });

export const capitalizeWord = (raw: string): string =>
  raw.length === 0 ? raw : raw.charAt(0).toUpperCase() + raw.slice(1);
