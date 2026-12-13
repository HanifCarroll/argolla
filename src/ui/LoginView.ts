import type { Html } from "@effect/ui/html";

import { AppRoute } from "../routes.ts";
import { makeGoogleGIcon } from "./icons.ts";
import type { AppMessage, AppModel } from "./model.ts";

export function renderLoginView(h: Html.H<AppMessage>, model: AppModel) {
  const { user } = model.workspace;

  return h.section
    .class(
      "mx-auto mt-8 max-w-md rounded-2xl border border-border bg-surface p-6 shadow-sm sm:mt-14 sm:p-8"
    )
    .children(
      h.div
        .class("mb-5 flex items-center gap-3.5")
        .children(
          h.div
            .class(
              "flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-xl font-bold text-primary-foreground"
            )
            .children("C"),
          h.div.children(
            h.h1
              .class("text-xl font-semibold tracking-tight")
              .children("Welcome to Clasp"),
            h.p
              .class("text-sm text-muted-foreground")
              .children("Your jewelry supplies, costs & piece counts")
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
                  "flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 py-3 text-base font-semibold text-primary-foreground transition hover:opacity-95"
                )
                .children("Open My Shop")
            )
        : h.div
            .class("space-y-4")
            .children(
              h.p
                .class("text-sm leading-relaxed text-muted-foreground")
                .children(
                  "Keep track of your chains, pearls, store item codes, and how many pieces you can make right now."
                ),
              h.a
                .attr("href", "/auth/google")
                .class(
                  "flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-border bg-background px-4 py-3 text-base font-semibold text-foreground shadow-xs transition hover:bg-muted"
                )
                .children(
                  makeGoogleGIcon(h, "h-5 w-5 shrink-0"),
                  h.span.children("Continue with Google")
                ),
              h.p
                .class("text-center text-xs text-muted-foreground")
                .children(
                  "Private shop space. You stay signed in on this phone."
                )
            )
    );
}
