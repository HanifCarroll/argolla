import { Input } from "@effect/ui-kit";
import type { Html } from "@effect/ui/html";

import { makeSearchIcon } from "./icons.ts";

/**
 * Shared class tokens backed by `src/client/design-system.css`
 * ("Grafito y Peonía" palette). Edit the CSS tokens or these maps to update
 * spacing, radii, and button styles across the whole application.
 */
export const ds = {
  header: {
    bar: "ds-header sticky top-0 z-20 border-b border-border bg-surface/92 px-4 py-3 backdrop-blur-md sm:px-6",
    inner:
      "ds-header-inner mx-auto flex max-w-4xl items-center justify-between gap-3",
  },
  card: {
    base: "ds-card",
    padded: "ds-card p-4",
    inset: "ds-card-inset",
    empty: "ds-card-empty space-y-3 p-6 text-center",
  },
  btn: {
    primaryPill:
      "ds-btn-primary min-h-10 px-4 py-2 text-sm disabled:opacity-50",
    primaryBlock:
      "ds-btn-primary min-h-11 rounded-xl px-5 py-2 text-sm disabled:opacity-50",
    soft: "ds-btn-soft min-h-10 px-3.5 py-2 text-xs disabled:opacity-50",
    secondary:
      "ds-btn-secondary min-h-10 px-3.5 py-2 text-xs disabled:opacity-50",
    danger: "ds-btn-danger min-h-10 px-3.5 py-2 text-xs disabled:opacity-50",
    link: "inline-flex items-center gap-0.5 text-xs font-semibold text-primary-text transition hover:opacity-80",
    reveal:
      "inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground",
  },
  input: {
    base: "ds-input min-h-11 w-full px-3.5 text-base",
    compact: "ds-input min-h-10 w-full px-3 text-base",
  },
  segmented: {
    track: "ds-segmented",
    track2: "ds-segmented-2",
    item: (active: boolean) =>
      active
        ? "ds-segmented-item ds-segmented-item-active"
        : "ds-segmented-item hover:text-foreground",
  },
  badge: {
    count: "ds-badge-count",
    neutral: "ds-badge-count",
    low: "ds-badge-low",
    success: "ds-badge-success",
  },
} as const;

export const renderSearchField = <M>(
  h: Html.H<M>,
  options: {
    readonly value: string;
    readonly placeholder: string;
    readonly ariaLabel: string;
    readonly onUpdate: (value: string) => M;
  }
) =>
  h.div.class("relative").children(
    h.span
      .class(
        "pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted-foreground"
      )
      .children(makeSearchIcon(h, "h-4 w-4")),
    Input(h, {
      props: { value: options.value, disabled: false },
      onUpdate: ({ value }) => options.onUpdate(value),
    })
      .attr("type", "search")
      .attr("aria-label", options.ariaLabel)
      .attr("placeholder", options.placeholder)
      .class(`${ds.input.base} pl-10`)
  );
