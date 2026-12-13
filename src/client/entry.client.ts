import { Router } from "@effect/ui";
import { BrowserRouter, HtmlHydrate } from "@effect/ui/html";
import type { HtmlServer } from "@effect/ui/html";
import { Effect, Layer } from "effect";

import { App } from "../App.ts";
import { AppRoute } from "../routes.ts";
import { ClaspClient, ClaspCommandsLayer } from "../services/ClaspClient.ts";

const registerServiceWorker = async (): Promise<void> => {
  if (
    typeof navigator === "undefined" ||
    !("serviceWorker" in navigator) ||
    window.location.protocol !== "https:"
  ) {
    return;
  }
  try {
    await navigator.serviceWorker.register("/sw.js");
  } catch (error: unknown) {
    console.warn("Service worker registration skipped:", String(error));
  }
};

const container = document.querySelector("#app");
const stateScript = document.querySelector("#state");

if (container) {
  const rawState = stateScript?.textContent
    ? (JSON.parse(stateScript.textContent) as unknown)
    : {};
  const state =
    typeof rawState === "object" && rawState !== null
      ? (rawState as HtmlServer.Rendered<unknown>["state"])
      : {};

  const ClientCommands = ClaspCommandsLayer.pipe(
    Layer.provide(ClaspClient.browserLayer)
  );

  const ClientMain = HtmlHydrate.hydrate(
    App,
    Router.props(AppRoute),
    container,
    state
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        BrowserRouter.layer({
          routes: AppRoute,
          base: import.meta.env.BASE_URL,
        }),
        ClientCommands
      )
    )
  );

  Effect.runFork(Layer.launch(ClientMain as Layer.Layer<never>));
  void registerServiceWorker();
}
