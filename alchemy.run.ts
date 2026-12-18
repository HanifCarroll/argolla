import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import { APP_RECIPE } from "./src/config/recipe.ts";

const optionalSecret = (name: string) =>
  Config.Redacted(name).pipe(Config.withDefault(Redacted.make("")));

const stageName = (stage: string, base: string): string =>
  stage === "production" ? base : `${base}-${stage}`;

export default Alchemy.Stack(
  APP_RECIPE.slug,
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const stage = yield* Alchemy.Stage;
    const isProduction = stage === "production";
    const adoptExisting = Alchemy.AdoptPolicy.adopt(isProduction);

    const db = yield* Cloudflare.D1.Database("DB", {
      name: stageName(stage, APP_RECIPE.slug),
      migrations: "./migrations",
    }).pipe(adoptExisting);

    const web = yield* Cloudflare.Website.EffectUI("Web", {
      name: stageName(stage, APP_RECIPE.slug),
      ...(isProduction
        ? {
            domain: {
              name: "warehouse.hanifcarroll.com",
              zoneName: "hanifcarroll.com",
            },
          }
        : {}),
      compatibility: {
        date: "2026-08-25",
        flags: [
          "nodejs_compat",
          "nodejs_compat_populate_process_env",
          "enable_request_signal",
        ],
      },
      assets: {
        runWorkerFirst: [
          "/*",
          "!/assets/*",
          "!/manifest.webmanifest",
          "!/sw.js",
          "!/icons/*",
          "!/favicon.ico",
        ],
      },
      workersDev: { enabled: !isProduction, previewsEnabled: false },
      env: {
        DB: db,
        AI: Cloudflare.Workers.AI(),
        SITE_ORIGIN: isProduction ? APP_RECIPE.origin : "http://127.0.0.1:5173",
        GOOGLE_CLIENT_ID: optionalSecret("GOOGLE_CLIENT_ID"),
        GOOGLE_CLIENT_SECRET: optionalSecret("GOOGLE_CLIENT_SECRET"),
        SESSION_SECRET: optionalSecret("SESSION_SECRET"),
        ALLOWED_EMAILS: optionalSecret("ALLOWED_EMAILS"),
        VISION_PROVIDER: optionalSecret("VISION_PROVIDER"),
        VISION_MODEL: optionalSecret("VISION_MODEL"),
        OPENAI_API_KEY: optionalSecret("OPENAI_API_KEY"),
        GEMINI_API_KEY: optionalSecret("GEMINI_API_KEY"),
      },
    }).pipe(adoptExisting);

    return {
      stage,
      webUrl: web.url.as<string>(),
    };
  })
);
