import type { HtmlServer } from "@effect/ui/html";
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
import { COPY_AUTH, COPY_ERRORS } from "../copy/esAr.ts";
import type { SessionUser } from "../domain/types.ts";
import { AppRoute } from "../routes.ts";
import { AppConfig } from "../services/AppConfig.ts";
import {
  Auth,
  LEGACY_SESSION_COOKIE_NAME,
  RequestSessionUser,
  SESSION_COOKIE_NAME,
} from "../services/Auth.ts";
import { ClaspCommandsLayer } from "../services/ClaspClient.ts";
import { ClaspClientServerLayer } from "../services/ClaspServer.ts";
import { Db } from "../services/Db.ts";
import { AppApi } from "./api.ts";
import { injectRuntimeIntoHtml } from "./html-runtime.ts";
import { SECURITY_HEADERS, verifySameOriginRequest } from "./security.ts";

export interface AppServerOptions {
  readonly document: (rendered: HtmlServer.Rendered<unknown>) => string;
  readonly base?: string | undefined;
}

const isPublicAuthExemptPath = (pathname: string): boolean =>
  pathname === "/api/health" ||
  pathname === "/login" ||
  pathname.startsWith("/auth/") ||
  pathname === "/robots.txt" ||
  pathname === "/sitemap.xml" ||
  pathname === "/manifest.webmanifest" ||
  pathname === "/sw.js" ||
  pathname.startsWith("/icons/") ||
  pathname.startsWith("/assets/") ||
  pathname.startsWith("/@") ||
  pathname.startsWith("/src/") ||
  pathname.startsWith("/node_modules/");

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const authErrorHtmlResponse = (
  status: number,
  title: string,
  message: string
): HttpServerResponse.HttpServerResponse => {
  const html = [
    "<!doctype html>",
    '<html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)} — Warehouse</title>`,
    "<style>body{font-family:system-ui,sans-serif;background:#F6F6F7;color:#141416;margin:0;padding:2rem;display:grid;place-items:center;min-height:100vh}.card{max-width:26rem;background:#FFF;border:1px solid #E5E5E7;border-radius:1rem;padding:1.5rem}h1{margin:0 0 .5rem;font-size:1.25rem}p{margin:0 0 1.25rem;color:#63636B;line-height:1.5}a{display:inline-block;background:#DF5686;color:#FFF;text-decoration:none;padding:.65rem 1rem;border-radius:9999px;font-weight:600}</style>",
    `</head><body><main class="card"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><a href="/login">Volver a ingresar</a></main></body></html>`,
  ].join("");

  return HttpServerResponse.fromWeb(
    new Response(html, {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    })
  );
};

const redirectWithCookies = (
  location: string,
  cookies: ReadonlyArray<string>
): HttpServerResponse.HttpServerResponse => {
  const headers = new Headers({
    location,
    "cache-control": "no-store",
  });
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }
  return HttpServerResponse.fromWeb(
    new Response(null, { status: 302, headers })
  );
};

const SystemHandlers = HttpApiBuilder.group(AppApi, "system", (handlers) =>
  handlers
    .handle("health", () =>
      Effect.gen(function* () {
        const db = yield* Db;
        const auth = yield* Auth;
        const [dbOk, authConfigured] = yield* Effect.all(
          [db.ping.pipe(Effect.orElseSucceed(() => false)), auth.isConfigured],
          { concurrency: "unbounded" }
        );

        return {
          ok: true,
          runtime: "effect-ui" as const,
          dbOk,
          authConfigured,
        };
      })
    )
    .handle("me", () =>
      Effect.gen(function* () {
        const cachedUser = yield* RequestSessionUser;
        if (Option.isSome(cachedUser)) {
          return cachedUser.value;
        }
        const request = yield* HttpServerRequest.HttpServerRequest;
        const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
          Effect.orDie
        );
        const auth = yield* Auth;
        const checked = yield* auth.authenticateRequest(webRequest);
        return checked._tag === "Authenticated" ? checked.user : null;
      })
    )
    .handle("workspace", () =>
      Effect.gen(function* () {
        const cachedUser = yield* RequestSessionUser;
        const db = yield* Db;
        let user: SessionUser | null;
        let data;

        if (Option.isSome(cachedUser)) {
          user = cachedUser.value;
          data = yield* db.getWorkspaceSnapshot;
        } else {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
            Effect.orDie
          );
          const auth = yield* Auth;
          const [checked, snapshot] = yield* Effect.all(
            [auth.authenticateRequest(webRequest), db.getWorkspaceSnapshot],
            { concurrency: "unbounded" }
          );
          user = checked._tag === "Authenticated" ? checked.user : null;
          data = snapshot;
        }

        return {
          user,
          serverNowIso: data.serverNowIso,
          materials: [...data.materials],
          designs: [...data.designs],
          customDesignTypes: [...data.customDesignTypes],
          suppliers: [...data.suppliers],
          forecasts: [...data.forecasts],
          lowStockMaterials: [...data.lowStockMaterials],
          recentBuilds: [...data.recentBuilds],
          sales: [...data.sales],
          salesHasMore: data.salesHasMore,
          salesMonthlyRollups: [...data.salesMonthlyRollups],
          salesDesignTotals: [...data.salesDesignTotals],
          salesDailyProfitSeries: [...data.salesDailyProfitSeries],
          expensesMonthlyRollups: [...data.expensesMonthlyRollups],
          expensesDailySeries: [...data.expensesDailySeries],
          materialPurchasesMonthlyRollups: [
            ...data.materialPurchasesMonthlyRollups,
          ],
          commissions: [...data.commissions],
          expenses: [...data.expenses],
          expensesHasMore: data.expensesHasMore,
        };
      })
    )
);

const MaterialsHandlers = HttpApiBuilder.group(
  AppApi,
  "materials",
  (handlers) =>
    handlers
      .handle("list", ({ query }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          const materials = yield* db.listMaterials({
            query: query.q,
            category: query.category,
            lowStockOnly: query.lowStock === "true",
          });
          return { materials: [...materials] };
        })
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.createMaterial({
            name: payload.name,
            category: payload.category,
            supplierName: payload.supplierName,
            supplierCode: payload.supplierCode ?? "",
            unit: payload.unit,
            stockQtyMillis: payload.stockQtyMillis,
            lowStockThresholdMillis: payload.lowStockThresholdMillis ?? 0,
            currentUnitCostMicros: payload.currentUnitCostMicros,
            currency: payload.currency,
            notes: payload.notes,
            photo: payload.photo,
            copyPhotoFromMaterialId: payload.copyPhotoFromMaterialId,
          });
        })
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.updateMaterial(params.id, payload);
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.deleteMaterial(params.id);
        })
      )
      .handle("replaceAndDelete", ({ params, payload }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.replaceAndDeleteMaterial(params.id, payload);
        })
      )
      .handle("createSupplier", ({ payload }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          const result = yield* db.addSupplier(payload.name);
          return {
            name: result.name,
            suppliers: [...result.suppliers],
          };
        })
      )
      .handle("purchase", ({ params, payload }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.recordPurchase(params.id, payload);
        })
      )
      .handle("adjust", ({ params, payload }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.recordAdjustment(params.id, payload);
        })
      )
      .handle("history", ({ params }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.getMaterialHistory(params.id);
        })
      )
);

const DesignsHandlers = HttpApiBuilder.group(AppApi, "designs", (handlers) =>
  handlers
    .handle("list", () =>
      Effect.gen(function* () {
        const db = yield* Db;
        const designs = yield* db.listDesigns;
        return { designs: [...designs] };
      })
    )
    .handle("create", ({ payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.createDesign(payload);
      })
    )
    .handle("update", ({ params, payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.updateDesign(params.id, payload);
      })
    )
    .handle("saveRecipe", ({ params, payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.saveRecipe(params.id, payload.lines);
      })
    )
    .handle("addPhotos", ({ params, payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.addDesignPhotos(params.id, payload.photos);
      })
    )
    .handle("deletePhoto", ({ params }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.deleteDesignPhoto(params.id, params.photoId);
      })
    )
    .handle("createType", ({ payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        const result = yield* db.addDesignType(payload.name);
        return {
          name: result.name,
          customDesignTypes: [...result.customDesignTypes],
        };
      })
    )
);

const ProductionHandlers = HttpApiBuilder.group(
  AppApi,
  "production",
  (handlers) =>
    handlers
      .handle("forecast", () =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.getForecastSnapshot;
        })
      )
      .handle("batchPlan", ({ payload }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.computeBatchPlan(payload.targets);
        })
      )
      .handle("listBuilds", ({ query }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          const builds = yield* db.listBuilds(
            30,
            query.cursorBuiltAt && query.cursorId
              ? { builtAt: query.cursorBuiltAt, id: query.cursorId }
              : undefined
          );
          return { builds: [...builds] };
        })
      )
      .handle("logBuild", ({ payload }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.logBuild(payload);
        })
      )
      .handle("voidBuild", ({ params }) =>
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db.voidBuild(params.id);
        })
      )
);

const SalesHandlers = HttpApiBuilder.group(AppApi, "sales", (handlers) =>
  handlers
    .handle("listSales", ({ query }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        const trimmedLimit = query.limit?.trim() ?? "";
        const parsedLimit =
          trimmedLimit.length === 0 ? undefined : Number(trimmedLimit);
        const limit =
          parsedLimit !== undefined && Number.isFinite(parsedLimit)
            ? parsedLimit
            : 50;
        const page = yield* db.listSales({
          limit,
          monthKey: query.month,
          channel: query.channel,
          cursorSoldAt: query.cursorSoldAt,
          cursorId: query.cursorId,
        });
        return { sales: [...page.sales], hasMore: page.hasMore };
      })
    )
    .handle("recordSale", ({ payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.recordSale(payload);
      })
    )
    .handle("voidSale", ({ params }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.voidSale(params.id);
      })
    )
    .handle("adjustFinishedStock", ({ params, payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.adjustFinishedStock(params.id, payload);
      })
    )
    .handle("transferLocalStock", ({ payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        const result = yield* db.transferLocalStock(payload);
        return { transfers: [...result.transfers] };
      })
    )
    .handle("listCommissions", ({ query }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        const commissions = yield* db.listCommissions({
          includeClosed: query.includeClosed === "true",
        });
        return { commissions: [...commissions] };
      })
    )
    .handle("createCommission", ({ payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.createCommission(payload);
      })
    )
    .handle("buildCommission", ({ params }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.buildCommission(params.id);
      })
    )
    .handle("deliverCommission", ({ params, payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.deliverCommission(params.id, payload);
      })
    )
    .handle("cancelCommission", ({ params }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.cancelCommission(params.id);
      })
    )
    .handle("listExpenses", ({ query }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        const rawLimit = query.limit ? Number(query.limit) : undefined;
        const opts: {
          monthKey?: string;
          limit?: number;
          cursorIncurredAt?: string;
          cursorId?: string;
        } = {};
        if (query.month !== undefined && query.month.trim().length > 0) {
          opts.monthKey = query.month.trim();
        }
        if (rawLimit !== undefined && Number.isFinite(rawLimit)) {
          opts.limit = rawLimit;
        }
        if (query.cursorIncurredAt !== undefined) {
          opts.cursorIncurredAt = query.cursorIncurredAt;
        }
        if (query.cursorId !== undefined) {
          opts.cursorId = query.cursorId;
        }
        const page = yield* db.listExpenses(opts);
        return { expenses: [...page.expenses], hasMore: page.hasMore };
      })
    )
    .handle("createExpense", ({ payload }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.createExpense(payload);
      })
    )
    .handle("voidExpense", ({ params }) =>
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.voidExpense(params.id);
      })
    )
);

const PlatformDepsLive = HttpPlatform.layer.pipe(
  Layer.provide(
    Layer.mergeAll(FileSystem.layerNoop({}), Path.layer, Etag.layerWeak)
  )
);

const ApiLayerLive = HttpApiBuilder.layer(AppApi).pipe(
  Layer.provide(
    Layer.mergeAll(
      SystemHandlers,
      MaterialsHandlers,
      DesignsHandlers,
      ProductionHandlers,
      SalesHandlers
    )
  ),
  Layer.provide(HttpServer.layerServices),
  Layer.provide(PlatformDepsLive),
  Layer.provide(Etag.layerWeak),
  Layer.provide(FileSystem.layerNoop({})),
  Layer.provide(Path.layer)
);

const InfraAndAuthRoutesLive = HttpRouter.use((router) =>
  Effect.gen(function* () {
    yield* router.add(
      "GET",
      "/robots.txt",
      Effect.succeed(
        HttpServerResponse.text("User-agent: *\nDisallow: /\n", {
          headers: { "content-type": "text/plain; charset=utf-8" },
        })
      )
    );

    yield* router.add(
      "GET",
      "/sitemap.xml",
      Effect.succeed(HttpServerResponse.text("Not Found", { status: 404 }))
    );

    yield* router.add(
      "GET",
      "/api/material-photos/:photoId",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
          Effect.orDie
        );
        const url = new URL(webRequest.url);
        const rawId = url.pathname.slice("/api/material-photos/".length);
        const photoId = decodeURIComponent(rawId).trim();
        if (photoId.length === 0 || photoId.includes("/")) {
          return HttpServerResponse.fromWeb(
            Response.json({ error: COPY_ERRORS.photoNotFound }, { status: 404 })
          );
        }
        const db = yield* Db;
        return yield* db.getMaterialPhotoBinary(photoId).pipe(
          Effect.map((photo) => {
            const binaryStr = atob(photo.dataBase64);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i += 1) {
              bytes[i] = binaryStr.codePointAt(i) ?? 0;
            }
            return HttpServerResponse.fromWeb(
              new Response(bytes, {
                status: 200,
                headers: {
                  "content-type": photo.mimeType,
                  "cache-control": "private, max-age=31536000, immutable",
                  "x-content-type-options": "nosniff",
                },
              })
            );
          }),
          Effect.catchTags({
            NotFoundError: () =>
              Effect.succeed(
                HttpServerResponse.fromWeb(
                  Response.json(
                    { error: COPY_ERRORS.photoNotFound },
                    { status: 404 }
                  )
                )
              ),
            DbUnavailableError: () =>
              Effect.succeed(
                HttpServerResponse.fromWeb(
                  Response.json(
                    { error: COPY_ERRORS.photoLoadFailed },
                    { status: 503 }
                  )
                )
              ),
            DbQueryError: () =>
              Effect.succeed(
                HttpServerResponse.fromWeb(
                  Response.json(
                    { error: COPY_ERRORS.photoLoadFailed },
                    { status: 500 }
                  )
                )
              ),
          })
        );
      })
    );

    yield* router.add(
      "GET",
      "/api/design-photos/:photoId",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
          Effect.orDie
        );
        const url = new URL(webRequest.url);
        const rawId = url.pathname.slice("/api/design-photos/".length);
        const photoId = decodeURIComponent(rawId).trim();
        if (photoId.length === 0 || photoId.includes("/")) {
          return HttpServerResponse.fromWeb(
            Response.json({ error: COPY_ERRORS.photoNotFound }, { status: 404 })
          );
        }
        const db = yield* Db;
        return yield* db.getDesignPhotoBinary(photoId).pipe(
          Effect.map((photo) => {
            const binaryStr = atob(photo.dataBase64);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i += 1) {
              bytes[i] = binaryStr.codePointAt(i) ?? 0;
            }
            return HttpServerResponse.fromWeb(
              new Response(bytes, {
                status: 200,
                headers: {
                  "content-type": photo.mimeType,
                  "cache-control": "private, max-age=31536000, immutable",
                  "x-content-type-options": "nosniff",
                },
              })
            );
          }),
          Effect.catchTags({
            NotFoundError: () =>
              Effect.succeed(
                HttpServerResponse.fromWeb(
                  Response.json(
                    { error: COPY_ERRORS.photoNotFound },
                    { status: 404 }
                  )
                )
              ),
            DbUnavailableError: () =>
              Effect.succeed(
                HttpServerResponse.fromWeb(
                  Response.json(
                    { error: COPY_ERRORS.photoLoadFailed },
                    { status: 503 }
                  )
                )
              ),
            DbQueryError: () =>
              Effect.succeed(
                HttpServerResponse.fromWeb(
                  Response.json(
                    { error: COPY_ERRORS.photoLoadFailed },
                    { status: 503 }
                  )
                )
              ),
          })
        );
      })
    );

    yield* router.add(
      "GET",
      "/auth/google",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
          Effect.orDie
        );
        const auth = yield* Auth;
        return yield* auth.startGoogleOAuth(webRequest).pipe(
          Effect.map(({ redirectUrl, setCookieHeader }) =>
            redirectWithCookies(redirectUrl, [setCookieHeader])
          ),
          Effect.catchTag("AuthMisconfiguredError", (err) =>
            Effect.succeed(
              authErrorHtmlResponse(
                403,
                COPY_AUTH.misconfiguredTitle,
                err.message
              )
            )
          )
        );
      })
    );

    yield* router.add(
      "GET",
      "/auth/google/callback",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
          Effect.orDie
        );
        const auth = yield* Auth;
        return yield* auth.handleGoogleCallback(webRequest).pipe(
          Effect.map(({ redirectUrl, setCookies }) =>
            redirectWithCookies(redirectUrl, setCookies)
          ),
          Effect.catchTags({
            AuthMisconfiguredError: (err) =>
              Effect.succeed(
                authErrorHtmlResponse(
                  403,
                  COPY_AUTH.misconfiguredTitle,
                  err.message
                )
              ),
            AuthDeniedError: (err) =>
              Effect.succeed(
                authErrorHtmlResponse(403, COPY_AUTH.deniedTitle, err.message)
              ),
            AuthExchangeError: (err) =>
              Effect.succeed(
                authErrorHtmlResponse(502, COPY_AUTH.exchangeTitle, err.message)
              ),
            DbUnavailableError: () =>
              Effect.succeed(
                authErrorHtmlResponse(
                  503,
                  COPY_AUTH.unavailableTitle,
                  COPY_AUTH.unavailableBody
                )
              ),
            DbQueryError: () =>
              Effect.succeed(
                authErrorHtmlResponse(
                  500,
                  COPY_AUTH.sessionErrorTitle,
                  COPY_AUTH.sessionErrorBody
                )
              ),
          })
        );
      })
    );

    yield* router.add(
      "POST",
      "/auth/logout",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
          Effect.orDie
        );
        const auth = yield* Auth;
        const isHttps = new URL(webRequest.url).protocol === "https:";
        const secureAttr = isHttps ? "; Secure" : "";
        const result = yield* auth.logout(webRequest).pipe(
          Effect.orElseSucceed(() => ({
            clearCookieHeader: `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureAttr}`,
            clearCookieHeaders: [
              `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureAttr}`,
              `${LEGACY_SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureAttr}`,
            ],
          }))
        );
        const clearCookies = result.clearCookieHeaders ?? [
          result.clearCookieHeader,
        ];
        const accept = webRequest.headers.get("accept") ?? "";
        if (accept.includes("application/json")) {
          const headers = new Headers({ "cache-control": "no-store" });
          for (const cookie of clearCookies) {
            headers.append("set-cookie", cookie);
          }
          return HttpServerResponse.fromWeb(
            Response.json({ ok: true }, { status: 200, headers })
          );
        }
        return redirectWithCookies("/login", clearCookies);
      })
    );
  })
);

const SecurityAndAuthMiddlewareLive = HttpRouter.middleware(
  (httpEffect) =>
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
        Effect.orDie
      );
      const blocked = verifySameOriginRequest(webRequest);
      if (blocked) {
        return HttpServerResponse.fromWeb(blocked);
      }

      const url = new URL(webRequest.url);
      let refreshCookieHeader: Option.Option<string> = Option.none();
      let authenticatedUser: Option.Option<SessionUser> = Option.none();

      if (!isPublicAuthExemptPath(url.pathname)) {
        const auth = yield* Auth;
        const authResult = yield* auth.authenticateRequest(webRequest);

        if (authResult._tag === "Misconfigured") {
          if (url.pathname.startsWith("/api/")) {
            return HttpServerResponse.fromWeb(
              Response.json(
                { error: authResult.message },
                { status: 403, headers: { "cache-control": "no-store" } }
              )
            );
          }
          return HttpServerResponse.setHeaders(
            authErrorHtmlResponse(
              403,
              COPY_AUTH.signInRequiredTitle,
              authResult.message
            ),
            SECURITY_HEADERS
          );
        }

        if (authResult._tag === "Unauthenticated") {
          if (url.pathname.startsWith("/api/")) {
            return HttpServerResponse.fromWeb(
              Response.json(
                { error: COPY_ERRORS.signInRequired },
                { status: 401, headers: { "cache-control": "no-store" } }
              )
            );
          }
          return HttpServerResponse.setHeaders(
            redirectWithCookies("/login", []),
            SECURITY_HEADERS
          );
        }

        authenticatedUser = Option.some(authResult.user);
        ({ refreshCookieHeader } = authResult);
      } else if (url.pathname === "/login") {
        const auth = yield* Auth;
        const authResult = yield* auth.authenticateRequest(webRequest).pipe(
          Effect.orElseSucceed(() => ({ _tag: "Unauthenticated" as const })),
          Effect.catchDefect(() =>
            Effect.succeed({ _tag: "Unauthenticated" as const })
          )
        );
        if (authResult._tag === "Authenticated") {
          authenticatedUser = Option.some(authResult.user);
          ({ refreshCookieHeader } = authResult);
        }
      }

      let response = yield* httpEffect.pipe(
        Effect.provideService(RequestSessionUser, authenticatedUser)
      );

      if (
        response.body._tag === "Uint8Array" &&
        response.body.contentType.startsWith("text/html")
      ) {
        const appConfig = yield* AppConfig;
        const cfg = yield* appConfig.current;
        const rawHtml = new TextDecoder().decode(response.body.body);
        const enrichedHtml = injectRuntimeIntoHtml(rawHtml, {
          siteOrigin: cfg.siteOrigin,
        });
        response = HttpServerResponse.setHeader(
          HttpServerResponse.text(enrichedHtml, {
            status: response.status,
            headers: response.headers,
            contentType: "text/html",
          }),
          "cache-control",
          "private, no-store"
        );
      }

      if (Option.isSome(refreshCookieHeader)) {
        response = HttpServerResponse.setHeader(
          response,
          "set-cookie",
          refreshCookieHeader.value
        );
      }

      return HttpServerResponse.setHeaders(response, SECURITY_HEADERS);
    }),
  { global: true }
);

export function makeServerRouterLayer(options: AppServerOptions) {
  const PagesLayer = htmlLayerHttp(App, {
    routes: AppRoute,
    budget: "1 second",
    document: options.document,
    ...(options.base === undefined ? {} : { base: options.base }),
    status: (route, rendered) => {
      const isNotFound = AppRoute.match(route, {
        Home: () => false,
        Materials: () => false,
        Designs: () => false,
        Stock: () => false,
        Login: () => false,
        NotFound: () => true,
      });
      if (isNotFound) return 404;
      return rendered.failures.length > 0 ? 500 : 200;
    },
  });

  const ClaspServerCommands = ClaspCommandsLayer.pipe(
    Layer.provide(ClaspClientServerLayer)
  );

  return Layer.mergeAll(
    SecurityAndAuthMiddlewareLive,
    ApiLayerLive,
    InfraAndAuthRoutesLive,
    PagesLayer
  ).pipe(Layer.provide(ClaspServerCommands));
}
