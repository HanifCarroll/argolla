import type { Html } from "@effect/ui/html";

import { AppRoute } from "../routes.ts";
import { makeGoogleGIcon } from "./icons.ts";
import type { AppMessage, ViewModel } from "./model.ts";

export function renderLoginView(h: Html.H<AppMessage>, model: ViewModel) {
  const { user } = model.workspace;

  return h.section
    .class(
      "mx-auto mt-8 max-w-md rounded-2xl border border-border bg-surface p-6 shadow-sm sm:mt-14 sm:p-8"
    )
    .children(
      h.div
        .class("mb-5 flex items-center gap-3.5")
        .children(
          h.img
            .attr("src", "/icons/icon-192.png")
            .attr("alt", "Warehouse")
            .class("h-12 w-12 rounded-2xl border border-border object-cover"),
          h.div.children(
            h.h1
              .class("text-xl font-semibold tracking-tight")
              .children("Te damos la bienvenida a Warehouse"),
            h.p
              .class("text-sm text-muted-foreground")
              .children("Tus insumos, costos en pesos y piezas por armar")
          )
        ),

      user
        ? h.div
            .class("space-y-4")
            .children(
              h.p
                .class("text-sm text-muted-foreground")
                .children(`Ingresaste como ${user.email}.`),
              h.a
                .attr("href", AppRoute.Home.href())
                .class(
                  "flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 py-3 text-base font-semibold text-primary-foreground transition hover:opacity-95"
                )
                .children("Abrir mi taller"),
              h.form
                .attr("method", "post")
                .attr("action", "/auth/logout")
                .children(
                  h.button
                    .attr("type", "submit")
                    .class(
                      "flex min-h-11 w-full items-center justify-center rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"
                    )
                    .children("Cerrar sesión")
                )
            )
        : h.div
            .class("space-y-4")
            .children(
              h.p
                .class("text-sm leading-relaxed text-muted-foreground")
                .children(
                  "Llevá el control de tus cadenas, perlas, códigos del local y cuántas piezas podés armar en cualquier momento."
                ),
              h.a
                .attr("href", "/auth/google")
                .attr("target", "_top")
                .class(
                  "flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-border bg-background px-4 py-3 text-base font-semibold text-foreground shadow-xs transition hover:bg-muted"
                )
                .children(
                  makeGoogleGIcon(h, "h-5 w-5 shrink-0"),
                  h.span.children("Continuar con Google")
                ),
              h.div
                .class("space-y-1.5 text-center text-xs text-muted-foreground")
                .children(
                  h.p.children(
                    "Usamos tu cuenta de Google solo para confirmar tu identidad. Nunca publicamos ni accedemos a tus archivos."
                  ),
                  h.p.children(
                    "Espacio privado de tu taller. Tu sesión queda abierta en este dispositivo."
                  )
                )
            )
    );
}
