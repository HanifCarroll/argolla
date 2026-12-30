import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/vitest";
import type { D1Database } from "@cloudflare/workers-types";
import { Duration, Layer, Option } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpRouter } from "effect/http";
import { TestClock } from "effect/testing";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { COPY_AUTH, COPY_ERRORS } from "../../src/copy/esAr.ts";
import { makeServerRouterLayer } from "../../src/server/router.ts";
import { verifySameOriginRequest } from "../../src/server/security.ts";
import { AppConfig } from "../../src/services/AppConfig.ts";
import {
  Auth,
  GoogleOAuthClient,
  LEGACY_SESSION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from "../../src/services/Auth.ts";
import { Db } from "../../src/services/Db.ts";

const PROD_ORIGIN = "https://warehouse.hanifcarroll.com";

const runMigrations = async (db: D1Database): Promise<void> => {
  const dir = path.resolve(process.cwd(), "migrations");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .toSorted();
  const allStatements = files.flatMap((file) => {
    const rawSql = readFileSync(path.resolve(dir, file), "utf-8");
    return rawSql
      .split(";")
      .map((stmt) => stmt.replaceAll(/\s+/gu, " ").trim())
      .filter((stmt) => stmt.length > 0)
      .map((stmt) => `${stmt};`);
  });
  await db.exec(allStatements.join("\n"));
};

const extractCookieValue = (
  setCookieHeaders: ReadonlyArray<string>,
  name: string
): string | null => {
  for (const header of setCookieHeaders) {
    const prefix = `${name}=`;
    if (header.startsWith(prefix)) {
      const semi = header.indexOf(";");
      const raw =
        semi === -1
          ? header.slice(prefix.length)
          : header.slice(prefix.length, semi);
      return decodeURIComponent(raw);
    }
  }
  return null;
};

describe("Google OAuth allowlist, rolling 1-year sessions, fail-closed auth, and CSRF", () => {
  let mf: Miniflare;
  let d1: D1Database;

  beforeAll(async () => {
    mf = new Miniflare({
      workers: [
        {
          config: {
            name: "warehouse-auth-test",
            compatibilityDate: "2026-08-25",
            manifest: {
              mainModule: "index.js",
              modules: {
                "index.js": {
                  type: "esm",
                  contents:
                    'export default { fetch: () => new Response("ok") };',
                },
              },
            },
            env: {
              DB: { type: "d1", id: "warehouse-auth-db" },
            },
          },
        },
      ],
    });
    d1 = (await mf.getD1Database("DB")) as unknown as D1Database;
    await runMigrations(d1);
  });

  afterAll(async () => {
    await mf.dispose();
  });

  const makeLiveHandler = (
    configOverrides: Parameters<typeof AppConfig.testLayer>[0],
    googleUser: {
      readonly email: string;
      readonly emailVerified: boolean;
      readonly name: string;
    },
    withTestClock = false
  ) => {
    const cfgLayer = AppConfig.testLayer(configOverrides);
    const dbLayer = Db.fromD1(d1);
    const googleLayer = GoogleOAuthClient.testLayer(googleUser);
    const authDeps = Layer.mergeAll(
      cfgLayer,
      dbLayer,
      googleLayer,
      SecureRandom.layerWebCrypto
    );
    const authLayer = Auth.liveLayer.pipe(Layer.provide(authDeps));
    const baseLayer = makeServerRouterLayer({
      document: (rendered) =>
        `<!doctype html><html><head>${rendered.head}</head><body><div id="app">${rendered.html}</div></body></html>`,
    }).pipe(Layer.provideMerge(Layer.mergeAll(cfgLayer, dbLayer, authLayer)));
    return HttpRouter.toWebHandler(
      withTestClock
        ? baseLayer.pipe(Layer.provideMerge(TestClock.layer()))
        : baseLayer,
      { disableLogger: true }
    );
  };

  it("fails closed with 403 when auth config is missing and restricts DEV_ALLOW_INSECURE to localhost", async () => {
    const handler = makeLiveHandler(
      {
        googleClientId: Option.none(),
        googleClientSecret: Option.none(),
        sessionSecret: Option.none(),
        allowedEmails: [],
        devAllowInsecure: true,
      },
      { email: "maker@example.com", emailVerified: true, name: "Maker" }
    );
    await handler.ready();
    try {
      const prodBlocked = await handler.handler(
        new Request(`${PROD_ORIGIN}/api/materials`)
      );
      expect(prodBlocked.status).toBe(403);

      const prodPageBlocked = await handler.handler(
        new Request(`${PROD_ORIGIN}/`)
      );
      expect(prodPageBlocked.status).toBe(403);

      const localAllowed = await handler.handler(
        new Request("http://127.0.0.1:5173/api/materials")
      );
      expect(localAllowed.status).toBe(200);

      const robots = await handler.handler(
        new Request(`${PROD_ORIGIN}/robots.txt`)
      );
      expect(robots.status).toBe(200);
      expect(await robots.text()).toContain("Disallow: /");

      const sitemap = await handler.handler(
        new Request(`${PROD_ORIGIN}/sitemap.xml`)
      );
      expect(sitemap.status).toBe(404);
    } finally {
      await handler.dispose();
    }
  });

  it("rejects non-allowlisted Google accounts and blocks unauthenticated API/page access", async () => {
    const handler = makeLiveHandler(
      { allowedEmails: ["maker@example.com"] },
      { email: "outsider@example.com", emailVerified: true, name: "Outsider" }
    );
    await handler.ready();
    try {
      const unauthApi = await handler.handler(
        new Request(`${PROD_ORIGIN}/api/materials`)
      );
      expect(unauthApi.status).toBe(401);
      expect(await unauthApi.json()).toEqual({
        error: "Iniciá sesión para continuar.",
      });

      const unauthPhoto = await handler.handler(
        new Request(`${PROD_ORIGIN}/api/design-photos/dph-unauth-check`)
      );
      expect(unauthPhoto.status).toBe(401);

      const unauthMatPhoto = await handler.handler(
        new Request(`${PROD_ORIGIN}/api/material-photos/mph-unauth-check`)
      );
      expect(unauthMatPhoto.status).toBe(401);

      const unauthPage = await handler.handler(new Request(`${PROD_ORIGIN}/`));
      expect(unauthPage.status).toBe(302);
      expect(unauthPage.headers.get("location")).toBe("/login");

      const loginPage = await handler.handler(
        new Request(`${PROD_ORIGIN}/login`)
      );
      expect(loginPage.status).toBe(200);

      const startRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/auth/google`)
      );
      expect(startRes.status).toBe(302);
      const authRedirect = new URL(startRes.headers.get("location") ?? "");
      expect(authRedirect.origin).toBe("https://accounts.google.com");
      expect(authRedirect.searchParams.get("code_challenge_method")).toBe(
        "S256"
      );
      const state = authRedirect.searchParams.get("state") ?? "";
      const txCookie = extractCookieValue(
        startRes.headers.getSetCookie(),
        "warehouse_oauth_tx"
      );
      expect(txCookie).toBeTruthy();

      const deniedRes = await handler.handler(
        new Request(
          `${PROD_ORIGIN}/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`,
          {
            headers: {
              cookie: `warehouse_oauth_tx=${encodeURIComponent(txCookie ?? "")}`,
            },
          }
        )
      );
      expect(deniedRes.status).toBe(403);
      const deniedHtml = await deniedRes.text();
      expect(deniedHtml).toContain("No pudimos darte acceso");
      expect(deniedHtml).toContain(
        "no está autorizada para entrar a este taller"
      );
      expect(deniedHtml).toContain("Probá con otra cuenta");

      const cancelledRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/auth/google/callback?error=access_denied`)
      );
      expect(cancelledRes.status).toBe(403);
      const cancelledHtml = await cancelledRes.text();
      expect(cancelledHtml).toContain(COPY_AUTH.googleCancelled);
      expect(cancelledHtml).not.toContain("access_denied");

      const providerErrRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/auth/google/callback?error=server_error`)
      );
      expect(providerErrRes.status).toBe(502);
      const providerErrHtml = await providerErrRes.text();
      expect(providerErrHtml).toContain(COPY_AUTH.googleExchangeFailed);
      expect(providerErrHtml).not.toContain("Cancelaste");
    } finally {
      await handler.dispose();
    }
  });

  it("completes Google OAuth for allowlisted user, rolls 1-year session after 24h, and invalidates on logout", async () => {
    const handler = makeLiveHandler(
      { allowedEmails: ["maker@example.com"] },
      { email: "Maker@example.com", emailVerified: true, name: "Shop Maker" },
      false
    );
    await handler.ready();
    try {
      const startRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/auth/google`)
      );
      const authUrl = new URL(startRes.headers.get("location") ?? "");
      const state = authUrl.searchParams.get("state") ?? "";
      const txCookie =
        extractCookieValue(
          startRes.headers.getSetCookie(),
          "warehouse_oauth_tx"
        ) ?? "";

      const cbRes = await handler.handler(
        new Request(
          `${PROD_ORIGIN}/auth/google/callback?code=valid-code&state=${encodeURIComponent(state)}`,
          {
            headers: {
              cookie: `warehouse_oauth_tx=${encodeURIComponent(txCookie)}`,
            },
          }
        )
      );
      expect(cbRes.status).toBe(302);
      expect(cbRes.headers.get("location")).toBe("/");
      const sessionToken = extractCookieValue(
        cbRes.headers.getSetCookie(),
        SESSION_COOKIE_NAME
      );
      expect(sessionToken).toBeTruthy();

      const malformedAnonLoginRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/login`, {
          headers: { cookie: "progress=50%" },
        })
      );
      expect(malformedAnonLoginRes.status).toBe(200);
      expect(await malformedAnonLoginRes.text()).toContain(
        "Continuar con Google"
      );

      const malformedSignedInLoginRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/login`, {
          headers: {
            cookie: `progress=50%; ${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken ?? "")}`,
          },
        })
      );
      expect(malformedSignedInLoginRes.status).toBe(200);
      const malformedSignedInHtml = await malformedSignedInLoginRes.text();
      expect(malformedSignedInHtml).toContain("Ingresaste como");
      expect(malformedSignedInHtml).toContain("Cerrar sesión");

      const malformedHomeRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/`, {
          headers: { cookie: "progress=50%" },
        })
      );
      expect(malformedHomeRes.status).toBe(302);
      expect(malformedHomeRes.headers.get("location")).toBe("/login");

      const anonLoginRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/login`)
      );
      expect(anonLoginRes.status).toBe(200);
      const anonLoginHtml = await anonLoginRes.text();
      expect(anonLoginHtml).toContain("Continuar con Google");
      expect(anonLoginHtml).not.toContain('action="/auth/logout"');

      const signedInLoginRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/login`, {
          headers: {
            cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken ?? "")}`,
          },
        })
      );
      expect(signedInLoginRes.status).toBe(200);
      const signedInLoginHtml = await signedInLoginRes.text();
      expect(signedInLoginHtml).toContain("Ingresaste como");
      expect(signedInLoginHtml).toContain("Abrir mi taller");
      expect(signedInLoginHtml).toContain('method="post"');
      expect(signedInLoginHtml).toContain('action="/auth/logout"');
      expect(signedInLoginHtml).toContain("Cerrar sesión");

      const meRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/api/me`, {
          headers: {
            cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken ?? "")}`,
          },
        })
      );
      expect(meRes.status).toBe(200);
      expect(await meRes.json()).toMatchObject({ email: "maker@example.com" });
      expect(meRes.headers.get("set-cookie")).toBeNull();

      // Authenticated HTML responses carry workshop data and must never be cached
      const homeHtmlRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/`, {
          headers: {
            cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken ?? "")}`,
          },
        })
      );
      expect(homeHtmlRes.status).toBe(200);
      expect(homeHtmlRes.headers.get("cache-control")).toBe(
        "private, no-store"
      );
      const loginHtmlRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/login`)
      );
      expect(loginHtmlRes.status).toBe(200);
      expect(loginHtmlRes.headers.get("cache-control")).toBe(
        "private, no-store"
      );

      await d1
        .prepare("UPDATE sessions SET last_seen_at = ?")
        .bind("2020-01-01T00:00:00.000Z")
        .run();

      const rolledRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/api/me`, {
          headers: {
            cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken ?? "")}`,
          },
        })
      );
      expect(rolledRes.status).toBe(200);
      expect(rolledRes.headers.get("set-cookie")).toContain(
        `${SESSION_COOKIE_NAME}=`
      );
      expect(rolledRes.headers.get("set-cookie")).toContain("Max-Age=31536000");

      const logoutRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/auth/logout`, {
          method: "POST",
          headers: {
            origin: PROD_ORIGIN,
            accept: "application/json",
            cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken ?? "")}`,
          },
        })
      );
      expect(logoutRes.status).toBe(200);

      const afterLogout = await handler.handler(
        new Request(`${PROD_ORIGIN}/api/materials`, {
          headers: {
            cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken ?? "")}`,
          },
        })
      );
      expect(afterLogout.status).toBe(401);
      expect(Duration.toMillis(Duration.days(365))).toBe(
        365 * 24 * 60 * 60 * 1000
      );

      // Legacy argolla_session cookie upgrades to warehouse_session without logging out and clears both on logout
      const startRes2 = await handler.handler(
        new Request(`${PROD_ORIGIN}/auth/google`)
      );
      const state2 =
        new URL(startRes2.headers.get("location") ?? "").searchParams.get(
          "state"
        ) ?? "";
      const txCookie2 =
        extractCookieValue(
          startRes2.headers.getSetCookie(),
          "warehouse_oauth_tx"
        ) ?? "";
      const cbRes2 = await handler.handler(
        new Request(
          `${PROD_ORIGIN}/auth/google/callback?code=valid-code&state=${encodeURIComponent(state2)}`,
          {
            headers: {
              cookie: `warehouse_oauth_tx=${encodeURIComponent(txCookie2)}`,
            },
          }
        )
      );
      const legacyToken = extractCookieValue(
        cbRes2.headers.getSetCookie(),
        SESSION_COOKIE_NAME
      );
      expect(legacyToken).toBeTruthy();

      const legacyMeRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/api/me`, {
          headers: {
            cookie: `${LEGACY_SESSION_COOKIE_NAME}=${encodeURIComponent(legacyToken ?? "")}`,
          },
        })
      );
      expect(legacyMeRes.status).toBe(200);
      expect(await legacyMeRes.json()).toMatchObject({
        email: "maker@example.com",
      });
      expect(legacyMeRes.headers.get("set-cookie")).toContain(
        `${SESSION_COOKIE_NAME}=`
      );

      const legacyLogoutRes = await handler.handler(
        new Request(`${PROD_ORIGIN}/auth/logout`, {
          method: "POST",
          headers: {
            origin: PROD_ORIGIN,
            accept: "application/json",
            cookie: `${LEGACY_SESSION_COOKIE_NAME}=${encodeURIComponent(legacyToken ?? "")}`,
          },
        })
      );
      expect(legacyLogoutRes.status).toBe(200);
      const clearedCookies = legacyLogoutRes.headers.getSetCookie().join(" | ");
      expect(clearedCookies).toContain(`${SESSION_COOKIE_NAME}=;`);
      expect(clearedCookies).toContain(`${LEGACY_SESSION_COOKIE_NAME}=;`);

      const afterLegacyLogout = await handler.handler(
        new Request(`${PROD_ORIGIN}/api/me`, {
          headers: {
            cookie: `${LEGACY_SESSION_COOKIE_NAME}=${encodeURIComponent(legacyToken ?? "")}`,
          },
        })
      );
      expect(afterLegacyLogout.status).toBe(401);
    } finally {
      await handler.dispose();
    }
  });

  propTest(
    "verifySameOriginRequest rejects cross-origin mutations across all mutating verbs",
    property(
      gen.constantFrom("POST", "PUT", "PATCH", "DELETE"),
      gen.constantFrom("https://evil.example", "http://other.local", "null"),
      (method, origin) => {
        const blocked = verifySameOriginRequest(
          new Request(`${PROD_ORIGIN}/api/materials`, {
            method,
            headers: { origin },
          })
        );
        expect(blocked?.status).toBe(403);
      }
    )
  );

  it("returns Spanish CSRF rejection copy for cross-site and cross-origin mutations", async () => {
    const crossSite = verifySameOriginRequest(
      new Request(`${PROD_ORIGIN}/api/materials`, {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      })
    );
    expect(crossSite?.status).toBe(403);
    expect(await crossSite?.json()).toEqual({
      error: COPY_ERRORS.csrfRejected,
    });

    const crossOrigin = verifySameOriginRequest(
      new Request(`${PROD_ORIGIN}/api/materials`, {
        method: "POST",
        headers: { origin: "https://evil.example" },
      })
    );
    expect(crossOrigin?.status).toBe(403);
    expect(await crossOrigin?.json()).toEqual({
      error: COPY_ERRORS.csrfRejected,
    });
  });
});
