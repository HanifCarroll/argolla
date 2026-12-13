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
    const base = h.option.key(opt.value).attr("value", opt.value);
    return (
      opt.value === selectedValue ? base.attr("selected", "") : base
    ).children(opt.label);
  });
