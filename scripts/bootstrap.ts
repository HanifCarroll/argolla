import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { Schema } from "effect";

import {
  APP_RECIPE,
  AppRecipeSchema,
  type AnalyticsMode,
  type AppRecipe,
  type AuthMode,
  type DatabaseMode,
  type VisibilityMode,
} from "../src/config/recipe.ts";

export type RecipePresetName =
  | "public-site"
  | "public-app"
  | "private-personal-app"
  | "private-with-ops";

const PRESETS: Readonly<Record<RecipePresetName, Partial<AppRecipe>>> = {
  "public-site": {
    visibility: "public",
    auth: "none",
    agentApi: false,
    database: "none",
    opsWorker: false,
    analytics: "posthog+cf",
  },
  "public-app": {
    visibility: "public",
    auth: "none",
    agentApi: false,
    database: "d1",
    opsWorker: false,
    analytics: "posthog+cf",
  },
  "private-personal-app": {
    visibility: "private",
    auth: "access",
    agentApi: true,
    database: "d1",
    opsWorker: false,
    analytics: "posthog+cf",
  },
  "private-with-ops": {
    visibility: "private",
    auth: "access",
    agentApi: true,
    database: "d1",
    opsWorker: true,
    analytics: "posthog+cf",
  },
};

export interface BootstrapOptions {
  readonly targetDir: string;
  readonly dryRun: boolean;
  readonly recipe: AppRecipe;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/u;

export function validateRecipeConsistency(recipe: AppRecipe): void {
  if (!SLUG_RE.test(recipe.slug)) {
    throw new Error(
      `Invalid slug "${recipe.slug}": must match /^[a-z0-9][a-z0-9-]*$/`
    );
  }
  if (
    !recipe.origin.startsWith("https://") &&
    !recipe.origin.startsWith("http://")
  ) {
    throw new Error(`Invalid origin "${recipe.origin}": expected http(s) URL`);
  }
  if (recipe.auth === "better-auth" && recipe.database !== "d1") {
    throw new Error('auth="better-auth" requires database="d1"');
  }
}

export function parseBootstrapArgs(
  argv: ReadonlyArray<string>,
  cwd = process.cwd()
): BootstrapOptions {
  let targetDir = cwd;
  let dryRun = false;
  let preset: RecipePresetName | undefined;
  let recipePath: string | undefined;
  const overrides: Record<string, unknown> = {};

  const valueFlags: Readonly<Record<string, (val: string) => void>> = {
    "--target-dir": (val) => {
      targetDir = path.resolve(cwd, val);
    },
    "--preset": (val) => {
      if (!(val in PRESETS)) {
        throw new Error(`Unknown preset: ${val}`);
      }
      preset = val as RecipePresetName;
    },
    "--recipe": (val) => {
      recipePath = path.resolve(cwd, val);
    },
    "--slug": (val) => {
      overrides.slug = val;
    },
    "--title": (val) => {
      overrides.title = val;
    },
    "--description": (val) => {
      overrides.description = val;
    },
    "--origin": (val) => {
      overrides.origin = val;
    },
    "--visibility": (val) => {
      overrides.visibility = val as VisibilityMode;
    },
    "--auth": (val) => {
      overrides.auth = val as AuthMode;
    },
    "--agent-api": (val) => {
      overrides.agentApi = val === "true";
    },
    "--database": (val) => {
      overrides.database = val as DatabaseMode;
    },
    "--ops-worker": (val) => {
      overrides.opsWorker = val === "true";
    },
    "--analytics": (val) => {
      overrides.analytics = val as AnalyticsMode;
    },
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage: bun run bootstrap -- [options]",
          "Presets: --preset public-site | public-app | private-personal-app | private-with-ops",
          "Flags: --slug --title --description --origin --visibility --auth --agent-api --database --ops-worker --analytics --recipe --target-dir --dry-run",
        ].join("\n")
      );
      process.exit(0);
    }
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    const next = argv[i + 1];
    const applyFlag = valueFlags[arg];
    if (applyFlag && next !== undefined) {
      i += 1;
      applyFlag(next);
    } else {
      throw new Error(`Unexpected or unknown argument: ${arg}`);
    }
  }

  let fileRecipe: Partial<AppRecipe> = {};
  if (recipePath) {
    fileRecipe = JSON.parse(
      readFileSync(recipePath, "utf-8")
    ) as Partial<AppRecipe>;
  }

  const candidate = {
    ...APP_RECIPE,
    ...(preset ? PRESETS[preset] : {}),
    ...fileRecipe,
    ...overrides,
  };

  const rawCandidate: unknown = candidate;
  const recipe = Schema.decodeUnknownSync(AppRecipeSchema)(rawCandidate);
  validateRecipeConsistency(recipe);

  return { targetDir, dryRun, recipe };
}

const renderRecipeTs = (
  recipe: AppRecipe
): string => `import { Schema } from "effect";

export const VisibilityModeSchema = Schema.Literals(["public", "private"]);
export type VisibilityMode = typeof VisibilityModeSchema.Type;

export const AuthModeSchema = Schema.Literals([
  "none",
  "access",
  "better-auth",
]);
export type AuthMode = typeof AuthModeSchema.Type;

export const DatabaseModeSchema = Schema.Literals(["d1", "none"]);
export type DatabaseMode = typeof DatabaseModeSchema.Type;

export const AnalyticsModeSchema = Schema.Literals([
  "posthog+cf",
  "cf",
  "none",
]);
export type AnalyticsMode = typeof AnalyticsModeSchema.Type;

export const AppRecipeSchema = Schema.Struct({
  slug: Schema.String,
  title: Schema.String,
  description: Schema.String,
  origin: Schema.String,
  visibility: VisibilityModeSchema,
  auth: AuthModeSchema,
  agentApi: Schema.Boolean,
  database: DatabaseModeSchema,
  opsWorker: Schema.Boolean,
  analytics: AnalyticsModeSchema,
});

export type AppRecipe = typeof AppRecipeSchema.Type;

export const APP_RECIPE: AppRecipe = ${JSON.stringify(recipe, null, 2)};
`;

const renderAlchemyTs = (recipe: AppRecipe): string => {
  const needsWorkerFirst =
    recipe.visibility === "private" || recipe.auth === "access";
  const lines: Array<string> = [
    `import * as Cloudflare from "@alchemy.run/cloudflare";`,
    `import * as Alchemy from "alchemy";`,
    `import * as Config from "effect/Config";`,
    `import * as Effect from "effect/Effect";`,
    `import * as Redacted from "effect/Redacted";`,
    ``,
    `import { APP_RECIPE } from "./src/config/recipe.ts";`,
    ``,
    `const optionalSecret = (name: string) =>`,
    `  Config.Redacted(name).pipe(Config.withDefault(Redacted.make("")));`,
    ``,
    `const stageName = (stage: string, base: string): string =>`,
    `  stage === "production" ? base : \`\${base}-\${stage}\`;`,
    ``,
    `export default Alchemy.Stack(`,
    `  APP_RECIPE.slug,`,
    `  {`,
    `    providers: Cloudflare.providers(),`,
    `    state: Cloudflare.state(),`,
    `  },`,
    `  Effect.gen(function* () {`,
    `    const stage = yield* Alchemy.Stage;`,
    `    const isProduction = stage === "production";`,
    `    const adoptExisting = Alchemy.AdoptPolicy.adopt(isProduction);`,
  ];

  if (recipe.database === "d1") {
    lines.push(
      ``,
      `    const db = yield* Cloudflare.D1.Database("DB", {`,
      `      name: stageName(stage, APP_RECIPE.slug),`,
      `      migrations: "./migrations",`,
      `    }).pipe(adoptExisting);`
    );
  }

  lines.push(
    ``,
    `    const web = yield* Cloudflare.Website.EffectUI("Web", {`,
    `      name: stageName(stage, APP_RECIPE.slug),`,
    `      compatibility: {`,
    `        date: "2026-08-25",`,
    `        flags: [`,
    `          "nodejs_compat",`,
    `          "nodejs_compat_populate_process_env",`,
    `          "enable_request_signal",`,
    `        ],`,
    `      },`,
    ...(needsWorkerFirst ? [`      assets: { runWorkerFirst: true },`] : []),
    `      workersDev: { enabled: !isProduction, previewsEnabled: false },`,
    `      env: {`,
    ...(recipe.database === "d1" ? [`        DB: db,`] : []),
    `        SITE_ORIGIN: isProduction ? APP_RECIPE.origin : "http://127.0.0.1:5173",`,
    ...(recipe.analytics === "posthog+cf"
      ? [`        PUBLIC_POSTHOG_KEY: optionalSecret("PUBLIC_POSTHOG_KEY"),`]
      : []),
    ...(recipe.analytics === "none"
      ? []
      : [
          `        PUBLIC_CF_BEACON_TOKEN: optionalSecret("PUBLIC_CF_BEACON_TOKEN"),`,
        ]),
    ...(recipe.auth === "access"
      ? [
          `        ACCESS_TEAM_DOMAIN: optionalSecret("ACCESS_TEAM_DOMAIN"),`,
          `        ACCESS_AUD: optionalSecret("ACCESS_AUD"),`,
        ]
      : []),
    ...(recipe.agentApi
      ? [`        AGENT_TOKEN: optionalSecret("AGENT_TOKEN"),`]
      : []),
    `      },`,
    `    }).pipe(adoptExisting);`
  );

  if (recipe.opsWorker) {
    lines.push(
      ``,
      `    const ops = yield* Cloudflare.Worker("Ops", {`,
      `      name: stageName(stage, \`\${APP_RECIPE.slug}-ops\`),`,
      `      main: "./src/ops/entry.ops.ts",`,
      `      crons: ["0 * * * *"],`,
      `      compatibility: {`,
      `        date: "2026-08-25",`,
      `        flags: ["nodejs_compat"],`,
      `      },`,
      `      env: {`,
      ...(recipe.database === "d1" ? [`        DB: db,`] : []),
      `      },`,
      `    }).pipe(adoptExisting);`
    );
  }

  lines.push(
    ``,
    `    return {`,
    `      stage,`,
    `      webUrl: web.url.as<string>(),`,
    ...(recipe.opsWorker ? [`      opsName: ops.name,`] : []),
    `    };`,
    `  })`,
    `);`
  );

  return `${lines.join("\n")}\n`;
};

const renderOpsEntryTs = (
  recipe: AppRecipe
): string => `import type { ScheduledController } from "@cloudflare/workers-types";
import { Clock, Effect } from "effect";

export default {
  async scheduled(controller: ScheduledController): Promise<void> {
    await Effect.runPromise(
      Effect.gen(function* () {
        const nowMs = yield* Clock.currentTimeMillis;
        yield* Effect.logInfo(
          "${recipe.slug}-ops scheduled tick",
          { cron: controller.cron, nowMs }
        );
      })
    );
  },
};
`;

const renderEnvExample = (recipe: AppRecipe): string => {
  const lines: Array<string> = [`# Site & SEO`, `SITE_ORIGIN=${recipe.origin}`];
  if (recipe.analytics === "posthog+cf") {
    lines.push(`PUBLIC_POSTHOG_KEY=`);
  }
  if (recipe.analytics !== "none") {
    lines.push(`PUBLIC_CF_BEACON_TOKEN=`);
  }
  if (recipe.auth === "access") {
    lines.push(
      ``,
      `# Cloudflare Access (fail closed 403 when unset)`,
      `ACCESS_TEAM_DOMAIN=`,
      `ACCESS_AUD=`,
      `DEV_ALLOW_INSECURE=false`
    );
  }
  if (recipe.agentApi) {
    lines.push(``, `# Agent Bearer Auth`, `AGENT_TOKEN=`);
  }
  lines.push(
    ``,
    `# Cloudflare Alchemy deploy credentials (set in GitHub secrets for CI deploys)`,
    `# CLOUDFLARE_ACCOUNT_ID=`,
    `# CLOUDFLARE_API_TOKEN=`
  );
  return `${lines.join("\n")}\n`;
};

const renderNoDbRoutesTs = (): string => `import { Route } from "@effect/ui";

export const AppRoute = Route.union({
  Home: Route.make("/"),
  Status: Route.make("/status"),
  NotFound: Route.make("/*"),
});

export type AppRoute = typeof AppRoute.Type;
`;

const renderNoDbApiTs = (): string => `import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import {
  AnalyticsModeSchema,
  AuthModeSchema,
  DatabaseModeSchema,
  VisibilityModeSchema,
} from "../config/recipe.ts";

export const HealthResponseSchema = Schema.Struct({
  ok: Schema.Boolean,
  runtime: Schema.Literal("effect-ui"),
  recipe: Schema.Struct({
    visibility: VisibilityModeSchema,
    auth: AuthModeSchema,
    database: DatabaseModeSchema,
    analytics: AnalyticsModeSchema,
  }),
});

export class AppApi extends HttpApi.make("web-app").add(
  HttpApiGroup.make("system").add(
    HttpApiEndpoint.get("health", "/api/health", {
      success: HealthResponseSchema,
    })
  )
) {}
`;

const renderNoDbAppTs =
  (): string => `import { Head, Router, UiSchema } from "@effect/ui";
import {
  Button,
  Drawer,
  NavigationLinks,
  Separator,
  Switch,
} from "@effect/ui-kit";
import { Html, HtmlHead } from "@effect/ui/html";
import { Schema } from "effect";

import { APP_RECIPE } from "./config/recipe.ts";
import { AppRoute } from "./routes.ts";

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  IncrementedCounter: {},
  ToggledTheme: { darkMode: Schema.Boolean },
  SetDrawerOpen: { open: Schema.Boolean },
});
export type AppMessage = typeof AppMessage.Type;

export const AppModel = Schema.Struct({
  route: AppRoute,
  clicks: Schema.Finite,
  darkMode: Schema.Boolean,
  drawerOpen: Schema.Boolean,
});
export type AppModel = typeof AppModel.Type;

const routeTitle = (route: AppRoute): string =>
  AppRoute.match(route, {
    Home: () => APP_RECIPE.title,
    Status: () => \`Status — \${APP_RECIPE.title}\`,
    NotFound: () => \`Page not found — \${APP_RECIPE.title}\`,
  });

const navItems = (route: AppRoute) => [
  {
    label: "Home",
    href: AppRoute.Home.href(),
    active: AppRoute.match(route, { Home: () => true, Status: () => false, NotFound: () => false }),
  },
  {
    label: "Status",
    href: AppRoute.Status.href(),
    active: AppRoute.match(route, { Home: () => false, Status: () => true, NotFound: () => false }),
  },
];

export const App = Html.component({
  name: "TemplateApp",
  props: Schema.Struct({ route: AppRoute }),
  model: AppModel,
  message: AppMessage,
}).make({
  init: ($) => ({
    route: $.props.route,
    clicks: 0,
    darkMode: false,
    drawerOpen: false,
  }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route, drawerOpen: false }),
    IncrementedCounter: ($) => $.evolve({ clicks: $.model.clicks + 1 }),
    ToggledTheme: ($, { darkMode }) => $.evolve({ darkMode }),
    SetDrawerOpen: ($, { open }) => $.evolve({ drawerOpen: open }),
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) =>
      AppMessage.ChangedRoute({ route })
    ),
  ],
  head: ({ model }) => [
    HtmlHead.lang("en"),
    HtmlHead.htmlData("data-theme", model.darkMode ? "dark" : "light"),
    Head.title(routeTitle(model.route)),
  ],
  view: (h, model) => {
    const items = navItems(model.route);
    return h.div.class("min-h-screen bg-background text-foreground").children(
      h.header.class("border-b border-border px-6 py-4").children(
        h.div.class("mx-auto flex max-w-4xl items-center justify-between gap-4").children(
          h.div.class("flex items-center gap-3").children(
            Drawer(h, {
              key: "mobile-nav",
              props: { open: model.drawerOpen, swipeDirection: "left" },
              onEmit: (event) => {
                if (event._tag === "RequestedOpen") return AppMessage.SetDrawerOpen({ open: true });
                if (event._tag === "RequestedClose") return AppMessage.SetDrawerOpen({ open: false });
                return undefined;
              },
              view: (drawer) =>
                h.div.class("sm:hidden").children(
                  drawer.trigger(h.button.attr("type", "button").class("rounded-md border border-border px-2.5 py-1.5 text-sm")).children("Menu"),
                  drawer.portal(h.div)?.children(
                    drawer.backdrop(h.div.class("fixed inset-0 z-40 bg-black/40")),
                    drawer.viewport(h.div.class("fixed inset-0 z-50 flex")).children(
                      drawer.popup(h.div.class("flex h-full w-64 flex-col gap-4 border-r border-border bg-background p-6")).children(
                        drawer.title(h.h2.class("text-base font-semibold")).children(APP_RECIPE.title),
                        Separator(h, { props: { orientation: "horizontal" } }).class("h-px bg-border"),
                        h.ul.class("flex flex-col gap-2 list-none").children(
                          items.map(({ href, label }) => h.li.key(label).children(h.a.attr("href", href).children(label)))
                        )
                      )
                    )
                  )
                ),
            }),
            h.a.attr("href", AppRoute.Home.href()).class("text-base font-semibold").children(APP_RECIPE.title)
          ),
          h.div.class("flex items-center gap-4").children(
            NavigationLinks(h, {
              view: (navigationLinks) =>
                navigationLinks.root(h.nav.attr("aria-label", "Primary").class("hidden sm:block")).children(
                  navigationLinks.list(h.ul.class("flex items-center gap-2 list-none")).children(
                    items.map(({ active, href, label }) =>
                      navigationLinks.item(h.li.key(label)).children(
                        navigationLinks.link({ element: h.a.attr("href", href), active }).children(label)
                      )
                    )
                  )
                ),
            }),
            Switch(h, {
              props: { checked: model.darkMode, name: "theme" },
              onToggle: ({ checked }) => AppMessage.ToggledTheme({ darkMode: checked }),
              view: (parts) =>
                h.label.class("flex cursor-pointer items-center gap-2 text-sm").children(
                  parts.root(h.button.attr("aria-label", "Dark theme")).children(parts.thumb(h.span))
                ),
            })
          )
        )
      ),
      h.main.class("mx-auto max-w-4xl px-6 py-10 space-y-6").children(
        AppRoute.match(model.route, {
          Home: () =>
            h.section.class("space-y-4").children(
              h.h1.class("text-3xl font-semibold").children(APP_RECIPE.title),
              h.p.class("text-muted-foreground").children(APP_RECIPE.description),
              Button(h, { onPress: AppMessage.IncrementedCounter() }).class("rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground").children(\`Interactions: \${model.clicks}\`)
            ),
          Status: () =>
            h.section.class("space-y-2").children(
              h.h1.class("text-2xl font-semibold").children("Runtime Status"),
              h.p.class("text-muted-foreground").children("Check /api/health for runtime status.")
            ),
          NotFound: () =>
            h.section.class("space-y-2").children(
              h.h1.class("text-2xl font-semibold").children("Page not found")
            ),
        })
      )
    );
  },
});
`;

const renderNoDbClientEntryTs =
  (): string => `import { Router } from "@effect/ui";
import { BrowserRouter, HtmlHydrate } from "@effect/ui/html";
import type { HtmlServer } from "@effect/ui/html";
import { Effect, Layer } from "effect";

import { App } from "../App.ts";
import { AppRoute } from "../routes.ts";
import { initAnalytics } from "./analytics.ts";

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

  const ClientMain = HtmlHydrate.hydrate(
    App,
    Router.props(AppRoute),
    container,
    state
  ).pipe(
    Layer.provide(
      BrowserRouter.layer({ routes: AppRoute, base: import.meta.env.BASE_URL })
    )
  );

  Effect.runFork(Layer.launch(ClientMain as Layer.Layer<never>));
  initAnalytics(import.meta.env.PUBLIC_POSTHOG_KEY);
}
`;

const renderRouterTs = (recipe: AppRecipe): string => {
  const hasDb = recipe.database === "d1";
  const hasAccess = recipe.auth === "access";
  const hasAgent = recipe.agentApi;
  const hasPosthog = recipe.analytics === "posthog+cf";

  return `import type { HtmlServer } from "@effect/ui/html";
import { layerHttp as htmlLayerHttp } from "@effect/ui/html/HtmlServerHttp";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import {
  Etag,
  HttpPlatform,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { App } from "../App.ts";
import { APP_RECIPE } from "../config/recipe.ts";
import { AppRoute } from "../routes.ts";
${hasAccess ? `import { AccessAuth, accessDeniedResponse } from "../services/AccessAuth.ts";\n` : ""}${hasAgent ? `import { AgentAuth, agentDeniedResponse } from "../services/AgentAuth.ts";\n` : ""}import { AppConfig } from "../services/AppConfig.ts";
${hasDb ? `import { Db, NoteNotFoundError } from "../services/Db.ts";\nimport {\n  CreateNoteCommand,\n  DeleteNoteCommand,\n  LoadNotesCommand,\n  NotesClient,\n} from "../services/NotesClient.ts";\n` : ""}${hasPosthog ? `import { proxyPosthogRequestEffect } from "../services/PosthogProxy.ts";\n` : ""}import { AppApi } from "./api.ts";
import { injectRuntimeIntoHtml } from "./html-runtime.ts";
import { SECURITY_HEADERS, verifySameOriginRequest } from "./security.ts";

export interface AppServerOptions {
  readonly document: (rendered: HtmlServer.Rendered<unknown>) => string;
  readonly base?: string | undefined;
}

const SystemHandlers = HttpApiBuilder.group(AppApi, "system", (handlers) =>
  handlers.handle("health", () =>
    Effect.gen(function* () {
${hasDb ? `      const db = yield* Db;\n      const dbOk = yield* db.ping.pipe(Effect.orElseSucceed(() => false));\n\n` : ""}      return {
        ok: true,
        runtime: "effect-ui" as const,
${hasDb ? `        dbOk,\n` : ""}        recipe: {
          visibility: APP_RECIPE.visibility,
          auth: APP_RECIPE.auth,
          database: APP_RECIPE.database,
          analytics: APP_RECIPE.analytics,
        },
      };
    })
  )
);
${
  hasDb
    ? `
const NotesHandlers = HttpApiBuilder.group(AppApi, "notes", (handlers) =>
  handlers
    .handle("list", () =>
      Effect.gen(function* () {
        const db = yield* Db;
        const notes = yield* db.listNotes;

        return { notes: [...notes] };
      })
    )
    .handle("create", ({ payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        const note = yield* db.createNote(payload.title);

        return note;
      })
    )
    .handle("remove", ({ params }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        const deleted = yield* db.deleteNote(params.id);
        if (Option.isNone(deleted)) {
          return yield* Effect.fail(new NoteNotFoundError({ id: params.id }));
        }

        return { deleted: true, id: deleted.value };
      })
    )
);
`
    : ""
}
const PlatformDepsLive = HttpPlatform.layer.pipe(
  Layer.provide(
    Layer.mergeAll(FileSystem.layerNoop({}), Path.layer, Etag.layerWeak)
  )
);

const ApiLayerLive = HttpApiBuilder.layer(AppApi).pipe(
  Layer.provide(${hasDb ? `Layer.mergeAll(SystemHandlers, NotesHandlers)` : `SystemHandlers`}),
  Layer.provide(HttpServer.layerServices),
  Layer.provide(PlatformDepsLive),
  Layer.provide(Etag.layerWeak),
  Layer.provide(FileSystem.layerNoop({})),
  Layer.provide(Path.layer)
);

const InfraRoutesLive = HttpRouter.use((router) =>
  Effect.gen(function* () {
    yield* router.add(
      "GET",
      "/robots.txt",
      Effect.gen(function* () {
        if (APP_RECIPE.visibility === "private") {
          return HttpServerResponse.text("User-agent: *\\nDisallow: /\\n", {
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
        }

        const appConfig = yield* AppConfig;
        const cfg = yield* appConfig.current;
        const origin = cfg.siteOrigin.replace(/\\/+$/u, "");

        return HttpServerResponse.text(
          \`User-agent: *\\nAllow: /\\nSitemap: \${origin}/sitemap.xml\\n\`,
          {
            headers: { "content-type": "text/plain; charset=utf-8" },
          }
        );
      })
    );

    yield* router.add(
      "GET",
      "/sitemap.xml",
      Effect.gen(function* () {
        if (APP_RECIPE.visibility === "private") {
          return HttpServerResponse.text("Not Found", { status: 404 });
        }

        const appConfig = yield* AppConfig;
        const cfg = yield* appConfig.current;
        const origin = cfg.siteOrigin.replace(/\\/+$/u, "");
        const xml = [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          \`  <url><loc>\${origin}/</loc></url>\`,
${hasDb ? `          \`  <url><loc>\${origin}/notes</loc></url>\`,\n` : ""}          \`  <url><loc>\${origin}/status</loc></url>\`,
          "</urlset>",
        ].join("\\n");

        return HttpServerResponse.text(xml, {
          headers: { "content-type": "application/xml; charset=utf-8" },
        });
      })
    );
${
  hasPosthog
    ? `
    if (APP_RECIPE.analytics === "posthog+cf") {
      yield* router.add(
        "*",
        "/_m/*",
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
            Effect.orDie
          );
          const response = yield* proxyPosthogRequestEffect(webRequest);

          return HttpServerResponse.fromWeb(response);
        })
      );
    }
`
    : ""
}  })
);

const SecurityMiddlewareLive = HttpRouter.middleware(
  (httpEffect) =>
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
        Effect.orDie
      );
${hasAgent ? `      const url = new URL(webRequest.url);\n      const isAgentRoute = APP_RECIPE.agentApi && url.pathname.startsWith("/api/agent/");\n      if (isAgentRoute) {\n        const agentAuth = yield* AgentAuth;\n        const agentCheck = yield* agentAuth.requireAgent(webRequest).pipe(Effect.flip, Effect.option);\n        if (Option.isSome(agentCheck)) {\n          return HttpServerResponse.fromWeb(agentDeniedResponse(agentCheck.value));\n        }\n      } else {\n` : ""}${hasAccess ? `        const accessAuth = yield* AccessAuth;\n        const denied = yield* accessAuth.requireAccess(webRequest).pipe(Effect.flip, Effect.option);\n        if (Option.isSome(denied)) {\n          return HttpServerResponse.fromWeb(accessDeniedResponse(denied.value));\n        }\n` : ""}        const blocked = verifySameOriginRequest(webRequest);
        if (blocked) {
          return HttpServerResponse.fromWeb(blocked);
        }
${hasAgent ? `      }\n` : ""}
      let response = yield* httpEffect;

      if (
        response.body._tag === "Uint8Array" &&
        response.body.contentType.startsWith("text/html")
      ) {
        const appConfig = yield* AppConfig;
        const cfg = yield* appConfig.current;
        const rawHtml = new TextDecoder().decode(response.body.body);
        const enrichedHtml = injectRuntimeIntoHtml(rawHtml, {
          posthogKey: Option.getOrNull(cfg.posthogKey),
          cfBeaconToken: Option.getOrNull(cfg.cfBeaconToken),
          siteOrigin: cfg.siteOrigin,
          analytics: APP_RECIPE.analytics,
        });
        response = HttpServerResponse.text(enrichedHtml, {
          status: response.status,
          headers: response.headers,
          contentType: "text/html",
        });
      }

      return HttpServerResponse.setHeaders(response, SECURITY_HEADERS);
    }),
  { global: true }
);

export function makeServerRouterLayer(options: AppServerOptions) {
  const PagesLayer = htmlLayerHttp(App, {
    routes: AppRoute,
    budget: "300 millis",
    document: options.document,
    ...(options.base === undefined ? {} : { base: options.base }),
    status: (route, rendered) => {
      if (AppRoute.match(route, { Home: () => false, ${hasDb ? "Notes: () => false, " : ""}Status: () => false, NotFound: () => true })) return 404;
      return rendered.failures.length > 0 ? 500 : 200;
    },
  });
${
  hasDb
    ? `
  const NotesCommandsLayer = Layer.mergeAll(
    LoadNotesCommand.layer,
    CreateNoteCommand.layer,
    DeleteNoteCommand.layer
  ).pipe(Layer.provide(NotesClientServerLayer));
`
    : ""
}
  return Layer.mergeAll(
    SecurityMiddlewareLive,
    ApiLayerLive,
    InfraRoutesLive,
    PagesLayer
  )${hasDb ? `.pipe(Layer.provide(NotesCommandsLayer))` : ""};
}
`;
};

const renderEntryServerTs = (recipe: AppRecipe): string => {
  const hasDb = recipe.database === "d1";
  const hasAccess = recipe.auth === "access";
  const hasAgent = recipe.agentApi;
  const baseLayers: Array<string> = ["AppConfig.cloudflareLayer"];
  if (hasDb) baseLayers.push("Db.cloudflareLayer");
  const authLayers: Array<string> = [];
  if (hasAccess) authLayers.push("AccessAuth.cloudflareLayer()");
  if (hasAgent) authLayers.push("AgentAuth.cloudflareLayer");

  return `import { Layer } from "effect";
import { document } from "virtual:@effect/ui/document";

${hasAccess ? `import { AccessAuth } from "../services/AccessAuth.ts";\n` : ""}${hasAgent ? `import { AgentAuth } from "../services/AgentAuth.ts";\n` : ""}import { AppConfig } from "../services/AppConfig.ts";
${hasDb ? `import { Db } from "../services/Db.ts";\n` : ""}import { makeServerRouterLayer } from "./router.ts";
${authLayers.length > 0 ? `\nconst AuthLayers = Layer.mergeAll(\n  ${authLayers.join(",\n  ")}\n).pipe(Layer.provide(AppConfig.cloudflareLayer));\n` : ""}
export default makeServerRouterLayer({
  document,
  base: import.meta.env.BASE_URL,
}).pipe(
  Layer.provideMerge(
    Layer.mergeAll(${[...baseLayers, ...(authLayers.length > 0 ? ["AuthLayers"] : [])].join(", ")})
  )
);

export const prerender: ReadonlyArray<string> = [];
`;
};

export function bootstrapProject(options: BootstrapOptions): {
  readonly written: ReadonlyArray<string>;
  readonly removed: ReadonlyArray<string>;
} {
  const { targetDir, dryRun, recipe } = options;
  const written: Array<string> = [];
  const removed: Array<string> = [];

  const writeTarget = (relPath: string, content: string): void => {
    written.push(relPath);
    if (dryRun) return;
    const abs = path.resolve(targetDir, relPath);
    mkdirSync(path.resolve(abs, ".."), { recursive: true });
    writeFileSync(abs, content, "utf-8");
  };

  const removeTarget = (relPath: string): void => {
    const abs = path.resolve(targetDir, relPath);
    if (!existsSync(abs)) return;
    removed.push(relPath);
    if (!dryRun) {
      rmSync(abs, { recursive: true, force: true });
    }
  };

  writeTarget("app.recipe.json", `${JSON.stringify(recipe, null, 2)}\n`);
  writeTarget("src/config/recipe.ts", renderRecipeTs(recipe));
  writeTarget("alchemy.run.ts", renderAlchemyTs(recipe));
  writeTarget(".env.example", renderEnvExample(recipe));

  const pkgPath = path.resolve(targetDir, "package.json");
  if (existsSync(pkgPath)) {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf-8")) as {
      name: string;
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      [key: string]: unknown;
    };
    pkg.name = recipe.slug;
    if (recipe.database === "none" && pkg.dependencies) {
      delete pkg.dependencies["@effect/sql-d1"];
    }
    if (recipe.analytics !== "posthog+cf" && pkg.dependencies) {
      delete pkg.dependencies["posthog-js"];
    }
    if (recipe.database === "none" && pkg.scripts) {
      pkg.scripts["test:tear"] = "echo No database Tear test configured";
      pkg.scripts["ci:full"] = "bun run build && git diff --check";
    }
    writeTarget("package.json", `${JSON.stringify(pkg, null, 2)}\n`);
  }

  if (recipe.opsWorker) {
    writeTarget("src/ops/entry.ops.ts", renderOpsEntryTs(recipe));
  } else {
    removeTarget("src/ops");
  }

  if (recipe.auth !== "access") {
    removeTarget("src/services/AccessAuth.ts");
  }
  if (!recipe.agentApi) {
    removeTarget("src/services/AgentAuth.ts");
  }
  if (recipe.analytics !== "posthog+cf") {
    removeTarget("src/services/PosthogProxy.ts");
  }
  if (recipe.database === "none") {
    removeTarget("migrations");
    removeTarget("src/config/notes.ts");
    removeTarget("src/services/Db.ts");
    removeTarget("src/services/NotesClient.ts");
    removeTarget("src/services/NotesServer.ts");
    removeTarget("tests/unit/d1.test.ts");
    removeTarget("tests/tear/notes.tear.ts");
    writeTarget("src/routes.ts", renderNoDbRoutesTs());
    writeTarget("src/server/api.ts", renderNoDbApiTs());
    writeTarget("src/App.ts", renderNoDbAppTs());
    writeTarget("src/client/entry.client.ts", renderNoDbClientEntryTs());
  }

  writeTarget("src/server/router.ts", renderRouterTs(recipe));
  writeTarget("src/server/entry.server.ts", renderEntryServerTs(recipe));

  writeTarget(
    "README.md",
    [
      `# ${recipe.title}`,
      ``,
      recipe.description,
      ``,
      `- **Origin:** \`${recipe.origin}\``,
      `- **Visibility / Auth:** \`${recipe.visibility}\` / \`${recipe.auth}\``,
      `- **Database / Ops Worker:** \`${recipe.database}\` / \`${String(recipe.opsWorker)}\``,
      `- **Analytics:** \`${recipe.analytics}\``,
      ``,
      `## Commands (run on Pro)`,
      ``,
      `- \`bun install --frozen-lockfile\``,
      `- \`bun run ci\``,
      `- \`./scripts/setup-wizard.sh\``,
      ``,
    ].join("\n")
  );

  return { written, removed };
}

if (import.meta.main) {
  const options = parseBootstrapArgs(process.argv.slice(2));
  const result = bootstrapProject(options);
  console.log(
    JSON.stringify(
      {
        dryRun: options.dryRun,
        recipe: options.recipe,
        written: result.written,
        removed: result.removed,
        wikiSnippet: [
          `# ${options.recipe.title}`,
          ``,
          `## Now`,
          `- Next: Run ./scripts/setup-wizard.sh and complete first deploy.`,
          `- Waiting on: Hanif`,
          ``,
          `## Summary`,
          `- Bootstrapped from web-app-template (${options.recipe.visibility}, auth=${options.recipe.auth}, db=${options.recipe.database}, ops=${String(options.recipe.opsWorker)}, analytics=${options.recipe.analytics}).`,
        ].join("\n"),
        agentsRepoEntry: `- **${options.recipe.slug}** (\`HanifCarroll/${options.recipe.slug}\`): ${options.recipe.description} Wiki: \`wiki/${options.recipe.slug}.md\`.`,
      },
      null,
      2
    )
  );
}
