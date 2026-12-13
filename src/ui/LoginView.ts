import type { Html } from "@effect/ui/html";

import { AppRoute } from "../routes.ts";
import type { AppMessage, AppModel } from "./model.ts";

export function renderLoginView(h: Html.H<AppMessage>, model: AppModel) {
  const { user } = model.workspace;

  return h.section
    .class(
      "mx-auto mt-8 max-w-md rounded-2xl border border-border bg-surface p-6 shadow-sm sm:mt-14 sm:p-8"
    )
    .children(
      h.div
        .class("mb-5 flex items-center gap-3")
        .children(
          h.div
            .class(
              "flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-lg font-bold text-primary-foreground"
            )
            .children("C"),
          h.div.children(
            h.h1
              .class("text-xl font-semibold tracking-tight")
              .children("Clasp"),
            h.p
              .class("text-xs text-muted-foreground")
              .children("Accessories studio inventory & costing")
          )
        ),

      user
        ? h.div
            .class("space-y-4")
            .children(
              h.p
                .class("text-sm text-muted-foreground")
                .children(`Signed in as ${user.email}.`),
              h.a
                .attr("href", AppRoute.Home.href())
                .class(
                  "flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-95"
                )
                .children("Open Forecast Dashboard")
            )
        : h.div
            .class("space-y-4")
            .children(
              h.p
                .class("text-sm leading-relaxed text-muted-foreground")
                .children(
                  "Sign in with an approved Google account to track raw materials, update supplier costs, log finished builds, and run AI photo checks."
                ),
              h.a
                .attr("href", "/auth/google")
                .class(
                  "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-95"
                )
                .children("Continue with Google"),
              h.p
                .class("text-center text-xs text-muted-foreground")
                .children(
                  "Private shop workspace. Sessions stay signed in for 1 year with regular use."
                )
            )
    );
}
