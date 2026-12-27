import {
  Clock,
  Context,
  DateTime,
  Effect,
  Layer,
  Option,
  Schema,
} from "effect";
import { SecureRandom } from "effect/crypto";

import type { SessionUser } from "../domain/types.ts";
import { AppConfig, type AppConfigShape } from "./AppConfig.ts";
import { Db, type DbError } from "./Db.ts";

export const SESSION_COOKIE_NAME = "warehouse_session";
export const LEGACY_SESSION_COOKIE_NAME = "argolla_session";
const OAUTH_TX_COOKIE_NAME = "warehouse_oauth_tx";

export const RequestSessionUser = Context.Reference<Option.Option<SessionUser>>(
  "warehouse/RequestSessionUser",
  { defaultValue: () => Option.none() }
);
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const SESSION_TTL_SECONDS = 365 * 24 * 60 * 60;
const SESSION_ROLL_THRESHOLD_MS = 24 * 60 * 60 * 1000;
const OAUTH_TX_TTL_MS = 10 * 60 * 1000;
const OAUTH_TX_TTL_SECONDS = 10 * 60;

export class AuthMisconfiguredError extends Schema.TaggedError<
  AuthMisconfiguredError,
  { readonly brand: unique symbol }
>()("AuthMisconfiguredError", {
  message: Schema.String,
}) {}

export class AuthDeniedError extends Schema.TaggedError<
  AuthDeniedError,
  { readonly brand: unique symbol }
>()("AuthDeniedError", {
  message: Schema.String,
}) {}

export class AuthExchangeError extends Schema.TaggedError<
  AuthExchangeError,
  { readonly brand: unique symbol }
>()("AuthExchangeError", {
  message: Schema.String,
}) {}

export type AuthCheckResult =
  | {
      readonly _tag: "Authenticated";
      readonly user: SessionUser;
      readonly refreshCookieHeader: Option.Option<string>;
    }
  | { readonly _tag: "Unauthenticated" }
  | { readonly _tag: "Misconfigured"; readonly message: string };

export interface GoogleUserInfo {
  readonly email: string;
  readonly emailVerified: boolean;
  readonly name: string;
}

export interface GoogleOAuthClientService {
  readonly exchangeCode: (input: {
    readonly code: string;
    readonly codeVerifier: string;
    readonly redirectUri: string;
    readonly clientId: string;
    readonly clientSecret: string;
  }) => Effect.Effect<GoogleUserInfo, AuthExchangeError>;
}

export class GoogleOAuthClient extends Context.Service<
  GoogleOAuthClient,
  GoogleOAuthClientService
>()("GoogleOAuthClient") {
  static readonly fetchLayer: Layer.Layer<GoogleOAuthClient> = Layer.succeed(
    GoogleOAuthClient,
    {
      exchangeCode: ({
        code,
        codeVerifier,
        redirectUri,
        clientId,
        clientSecret,
      }) =>
        Effect.tryPromise({
          try: async () => {
            const tokenRes = await fetch(
              "https://oauth2.googleapis.com/token",
              {
                method: "POST",
                headers: {
                  "content-type": "application/x-www-form-urlencoded",
                },
                body: new URLSearchParams({
                  code,
                  client_id: clientId,
                  client_secret: clientSecret,
                  redirect_uri: redirectUri,
                  grant_type: "authorization_code",
                  code_verifier: codeVerifier,
                }),
              }
            );
            if (!tokenRes.ok) {
              throw new Error(
                `Google token exchange failed (${tokenRes.status})`
              );
            }
            const tokenBody = (await tokenRes.json()) as {
              readonly access_token?: string;
            };
            if (!tokenBody.access_token) {
              throw new Error("Google token response missing access_token");
            }

            const profileRes = await fetch(
              "https://openidconnect.googleapis.com/v1/userinfo",
              {
                headers: {
                  authorization: `Bearer ${tokenBody.access_token}`,
                },
              }
            );
            if (!profileRes.ok) {
              throw new Error(
                `Google userinfo request failed (${profileRes.status})`
              );
            }
            const profile = (await profileRes.json()) as {
              readonly email?: string;
              readonly email_verified?: boolean;
              readonly name?: string;
            };
            if (!profile.email) {
              throw new Error("Google userinfo response missing email");
            }
            return {
              email: profile.email,
              emailVerified: profile.email_verified === true,
              name: profile.name?.trim() ?? profile.email,
            };
          },
          catch: (cause) =>
            new AuthExchangeError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),
    }
  );

  static readonly testLayer = (
    user: GoogleUserInfo
  ): Layer.Layer<GoogleOAuthClient> =>
    Layer.succeed(GoogleOAuthClient, {
      exchangeCode: () => Effect.succeed(user),
    });
}

export interface AuthService {
  readonly isConfigured: Effect.Effect<boolean>;
  readonly authenticateRequest: (
    request: Request
  ) => Effect.Effect<AuthCheckResult>;
  readonly startGoogleOAuth: (request: Request) => Effect.Effect<
    {
      readonly redirectUrl: string;
      readonly setCookieHeader: string;
    },
    AuthMisconfiguredError
  >;
  readonly handleGoogleCallback: (request: Request) => Effect.Effect<
    {
      readonly redirectUrl: string;
      readonly setCookies: ReadonlyArray<string>;
    },
    AuthMisconfiguredError | AuthDeniedError | AuthExchangeError | DbError
  >;
  readonly logout: (request: Request) => Effect.Effect<
    {
      readonly clearCookieHeader: string;
      readonly clearCookieHeaders?: ReadonlyArray<string>;
    },
    DbError
  >;
}

const isLocalhostHost = (hostname: string): boolean =>
  hostname === "localhost" || hostname === "127.0.0.1";

const isHttpsRequest = (request: Request, siteOrigin: string): boolean => {
  const reqProto = new URL(request.url).protocol;
  return reqProto === "https:" || siteOrigin.startsWith("https://");
};

const hasCompleteAuthConfig = (cfg: AppConfigShape): boolean =>
  Option.isSome(cfg.googleClientId) &&
  Option.isSome(cfg.googleClientSecret) &&
  Option.isSome(cfg.sessionSecret) &&
  cfg.allowedEmails.length > 0;

const parseCookies = (request: Request): ReadonlyMap<string, string> => {
  const header = request.headers.get("cookie") ?? "";
  const map = new Map<string, string>();
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key.length > 0) {
      map.set(key, decodeURIComponent(val));
    }
  }
  return map;
};

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
};

const fromBase64Url = (input: string): Uint8Array => {
  const padded = input
    .replaceAll("-", "+")
    .replaceAll("_", "/")
    .padEnd(Math.ceil(input.length / 4) * 4, "=");
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.codePointAt(i) ?? 0;
  }
  return out;
};

const sha256Hex = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  const bytes = new Uint8Array(digest);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
};

const sha256Base64Url = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return toBase64Url(new Uint8Array(digest));
};

const signHmac = async (secret: string, payload: string): Promise<string> => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload)
  );
  return toBase64Url(new Uint8Array(sig));
};

const timingSafeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let mismatches = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a.codePointAt(i) !== b.codePointAt(i)) {
      mismatches += 1;
    }
  }
  return mismatches === 0;
};

const formatNamedSessionCookie = (
  cookieName: string,
  token: string,
  secure: boolean,
  maxAge = SESSION_TTL_SECONDS
): string => {
  const parts = [
    `${cookieName}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
};

const formatSessionCookie = (
  token: string,
  secure: boolean,
  maxAge = SESSION_TTL_SECONDS
): string =>
  formatNamedSessionCookie(SESSION_COOKIE_NAME, token, secure, maxAge);

const formatTxCookie = (
  value: string,
  secure: boolean,
  maxAge = OAUTH_TX_TTL_SECONDS
): string => {
  const parts = [
    `${OAUTH_TX_COOKIE_NAME}=${encodeURIComponent(value)}`,
    "Path=/auth/google",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
};

const resolveCallbackOrigin = (
  request: Request,
  cfg: AppConfigShape
): string => {
  const url = new URL(request.url);
  if (isLocalhostHost(url.hostname)) {
    return url.origin;
  }
  return cfg.siteOrigin.replace(/\/+$/u, "");
};

interface OAuthTxPayload {
  readonly state: string;
  readonly codeVerifier: string;
  readonly exp: number;
}

const makeLiveAuthService = Effect.gen(function* () {
  const appConfig = yield* AppConfig;
  const db = yield* Db;
  const googleClient = yield* GoogleOAuthClient;
  const secureRandom = yield* SecureRandom.SecureRandom;

  return {
    isConfigured: appConfig.current.pipe(Effect.map(hasCompleteAuthConfig)),

    authenticateRequest: (request: Request) =>
      Effect.gen(function* () {
        const cfg = yield* appConfig.current;
        const reqUrl = new URL(request.url);
        const nowMs = yield* Clock.currentTimeMillis;

        if (cfg.devAllowInsecure && isLocalhostHost(reqUrl.hostname)) {
          const devExpires = DateTime.formatIso(
            DateTime.makeUnsafe(nowMs + SESSION_TTL_MS)
          );
          return {
            _tag: "Authenticated" as const,
            user: {
              email: "dev@localhost",
              displayName: "Local Dev",
              expiresAt: devExpires,
            },
            refreshCookieHeader: Option.none(),
          };
        }

        if (!hasCompleteAuthConfig(cfg)) {
          return {
            _tag: "Misconfigured" as const,
            message:
              "Google OAuth allowlist authentication is not configured (fail closed).",
          };
        }

        const cookies = parseCookies(request);
        const primaryToken = cookies.get(SESSION_COOKIE_NAME);
        const legacyToken = primaryToken
          ? undefined
          : cookies.get(LEGACY_SESSION_COOKIE_NAME);
        const rawToken = primaryToken ?? legacyToken;
        if (!rawToken) {
          return { _tag: "Unauthenticated" as const };
        }

        const tokenHash = yield* Effect.promise(
          async () => await sha256Hex(rawToken)
        );
        const sessionOpt = yield* db
          .getSessionByTokenHash(tokenHash)
          .pipe(Effect.orElseSucceed(() => Option.none()));

        if (Option.isNone(sessionOpt)) {
          return { _tag: "Unauthenticated" as const };
        }

        const session = sessionOpt.value;
        const expiresMs = DateTime.toEpochMillis(
          DateTime.makeUnsafe(session.expiresAt)
        );
        if (expiresMs <= nowMs) {
          yield* db.deleteSession(tokenHash).pipe(Effect.ignore);
          return { _tag: "Unauthenticated" as const };
        }

        if (!cfg.allowedEmails.includes(session.email.toLowerCase())) {
          yield* db.deleteSession(tokenHash).pipe(Effect.ignore);
          return { _tag: "Unauthenticated" as const };
        }

        const lastSeenMs = DateTime.toEpochMillis(
          DateTime.makeUnsafe(session.lastSeenAt)
        );
        let refreshCookieHeader: Option.Option<string> = Option.none();
        let activeExpiresAt = session.expiresAt;

        if (nowMs - lastSeenMs >= SESSION_ROLL_THRESHOLD_MS) {
          const nowIso = DateTime.formatIso(DateTime.makeUnsafe(nowMs));
          const newExpiresIso = DateTime.formatIso(
            DateTime.makeUnsafe(nowMs + SESSION_TTL_MS)
          );
          yield* db
            .touchSession(tokenHash, nowIso, newExpiresIso)
            .pipe(Effect.ignore);
          activeExpiresAt = newExpiresIso;
          refreshCookieHeader = Option.some(
            formatSessionCookie(
              rawToken,
              isHttpsRequest(request, cfg.siteOrigin)
            )
          );
        } else if (legacyToken !== undefined) {
          refreshCookieHeader = Option.some(
            formatSessionCookie(
              rawToken,
              isHttpsRequest(request, cfg.siteOrigin)
            )
          );
        }

        return {
          _tag: "Authenticated" as const,
          user: {
            email: session.email,
            displayName: session.displayName,
            expiresAt: activeExpiresAt,
          },
          refreshCookieHeader,
        };
      }),

    startGoogleOAuth: (request: Request) =>
      Effect.gen(function* () {
        const cfg = yield* appConfig.current;
        if (
          Option.isNone(cfg.googleClientId) ||
          Option.isNone(cfg.googleClientSecret) ||
          Option.isNone(cfg.sessionSecret) ||
          cfg.allowedEmails.length === 0
        ) {
          return yield* new AuthMisconfiguredError({
            message:
              "Google OAuth credentials and ALLOWED_EMAILS must be configured",
          });
        }

        const stateBytes = yield* secureRandom.randomBytes(24);
        const verifierBytes = yield* secureRandom.randomBytes(32);
        const state = toBase64Url(stateBytes);
        const codeVerifier = toBase64Url(verifierBytes);
        const codeChallenge = yield* Effect.promise(
          async () => await sha256Base64Url(codeVerifier)
        );
        const nowMs = yield* Clock.currentTimeMillis;

        const txPayload: OAuthTxPayload = {
          state,
          codeVerifier,
          exp: nowMs + OAUTH_TX_TTL_MS,
        };
        const encodedPayload = toBase64Url(
          new TextEncoder().encode(JSON.stringify(txPayload))
        );
        const sessionSecret = cfg.sessionSecret.value;
        const signature = yield* Effect.promise(
          async () => await signHmac(sessionSecret, encodedPayload)
        );
        const txValue = `${encodedPayload}.${signature}`;

        const origin = resolveCallbackOrigin(request, cfg);
        const redirectUri = `${origin}/auth/google/callback`;
        const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        authUrl.searchParams.set("client_id", cfg.googleClientId.value);
        authUrl.searchParams.set("redirect_uri", redirectUri);
        authUrl.searchParams.set("response_type", "code");
        authUrl.searchParams.set("scope", "openid email profile");
        authUrl.searchParams.set("state", state);
        authUrl.searchParams.set("code_challenge", codeChallenge);
        authUrl.searchParams.set("code_challenge_method", "S256");
        authUrl.searchParams.set("prompt", "select_account");

        return {
          redirectUrl: authUrl.toString(),
          setCookieHeader: formatTxCookie(
            txValue,
            isHttpsRequest(request, cfg.siteOrigin)
          ),
        };
      }),

    handleGoogleCallback: (request: Request) =>
      Effect.gen(function* () {
        const cfg = yield* appConfig.current;
        if (
          Option.isNone(cfg.googleClientId) ||
          Option.isNone(cfg.googleClientSecret) ||
          Option.isNone(cfg.sessionSecret) ||
          cfg.allowedEmails.length === 0
        ) {
          return yield* new AuthMisconfiguredError({
            message:
              "Google OAuth credentials and ALLOWED_EMAILS must be configured",
          });
        }

        const url = new URL(request.url);
        const oauthError = url.searchParams.get("error");
        if (oauthError) {
          return yield* new AuthDeniedError({
            message: `Google sign-in was cancelled or denied (${oauthError}).`,
          });
        }

        const code = url.searchParams.get("code") ?? "";
        const state = url.searchParams.get("state") ?? "";
        if (!code || !state) {
          return yield* new AuthDeniedError({
            message: "Faltó el código o estado de inicio de sesión.",
          });
        }

        const cookies = parseCookies(request);
        const rawTx = cookies.get(OAUTH_TX_COOKIE_NAME);
        if (!rawTx || !rawTx.includes(".")) {
          return yield* new AuthDeniedError({
            message: "Faltó la cookie de sesión. Probá entrar otra vez.",
          });
        }
        const dotIdx = rawTx.indexOf(".");
        const encodedPayload = rawTx.slice(0, dotIdx);
        const providedSig = rawTx.slice(dotIdx + 1);
        const sessionSecret = cfg.sessionSecret.value;
        const expectedSig = yield* Effect.promise(
          async () => await signHmac(sessionSecret, encodedPayload)
        );
        if (!timingSafeEqual(providedSig, expectedSig)) {
          return yield* new AuthDeniedError({
            message: "Invalid OAuth state signature.",
          });
        }

        const txPayload = yield* Effect.try({
          try: () => {
            const decodedJson = new TextDecoder().decode(
              fromBase64Url(encodedPayload)
            );
            return JSON.parse(decodedJson) as OAuthTxPayload;
          },
          catch: () =>
            new AuthDeniedError({
              message: "Malformed OAuth state payload.",
            }),
        });

        const nowMs = yield* Clock.currentTimeMillis;
        if (
          txPayload.exp <= nowMs ||
          !timingSafeEqual(state, txPayload.state)
        ) {
          return yield* new AuthDeniedError({
            message: "La sesión de ingreso venció. Probá entrar de nuevo.",
          });
        }

        const origin = resolveCallbackOrigin(request, cfg);
        const redirectUri = `${origin}/auth/google/callback`;
        const profile = yield* googleClient.exchangeCode({
          code,
          codeVerifier: txPayload.codeVerifier,
          redirectUri,
          clientId: cfg.googleClientId.value,
          clientSecret: cfg.googleClientSecret.value,
        });

        const normalizedEmail = profile.email.trim().toLowerCase();
        if (
          !profile.emailVerified ||
          !cfg.allowedEmails.includes(normalizedEmail)
        ) {
          return yield* new AuthDeniedError({
            message:
              "Esta cuenta de Google no está autorizada para entrar a este taller.",
          });
        }

        const sessionBytes = yield* secureRandom.randomBytes(32);
        const sessionToken = toBase64Url(sessionBytes);
        const tokenHash = yield* Effect.promise(
          async () => await sha256Hex(sessionToken)
        );
        const nowIso = DateTime.formatIso(DateTime.makeUnsafe(nowMs));
        const expiresAt = DateTime.formatIso(
          DateTime.makeUnsafe(nowMs + SESSION_TTL_MS)
        );

        yield* db.createSession({
          tokenHash,
          email: normalizedEmail,
          displayName: profile.name,
          createdAt: nowIso,
          lastSeenAt: nowIso,
          expiresAt,
        });

        const secure = isHttpsRequest(request, cfg.siteOrigin);
        return {
          redirectUrl: "/",
          setCookies: [
            formatSessionCookie(sessionToken, secure),
            formatTxCookie("", secure, 0),
          ],
        };
      }),

    logout: (request: Request) =>
      Effect.gen(function* () {
        const cfg = yield* appConfig.current;
        const cookies = parseCookies(request);
        const tokens = [
          ...new Set(
            [
              cookies.get(SESSION_COOKIE_NAME),
              cookies.get(LEGACY_SESSION_COOKIE_NAME),
            ].filter((token): token is string => Boolean(token))
          ),
        ];
        for (const rawToken of tokens) {
          const tokenHash = yield* Effect.promise(
            async () => await sha256Hex(rawToken)
          );
          yield* db.deleteSession(tokenHash);
        }
        const secure = isHttpsRequest(request, cfg.siteOrigin);
        const clearPrimary = formatSessionCookie("", secure, 0);
        const clearLegacy = formatNamedSessionCookie(
          LEGACY_SESSION_COOKIE_NAME,
          "",
          secure,
          0
        );
        return {
          clearCookieHeader: clearPrimary,
          clearCookieHeaders: [clearPrimary, clearLegacy],
        };
      }),
  } satisfies AuthService;
});

export class Auth extends Context.Service<Auth, AuthService>()("Auth") {
  static readonly liveLayer: Layer.Layer<
    Auth,
    never,
    AppConfig | Db | GoogleOAuthClient | SecureRandom.SecureRandom
  > = Layer.effect(Auth, makeLiveAuthService);

  static readonly cloudflareLayer: Layer.Layer<Auth, never, AppConfig | Db> =
    Auth.liveLayer.pipe(
      Layer.provide(
        Layer.mergeAll(
          GoogleOAuthClient.fetchLayer,
          SecureRandom.layerWebCrypto
        )
      )
    );

  static readonly testLayer = (user?: SessionUser): Layer.Layer<Auth> => {
    const resolvedUser: SessionUser = user ?? {
      email: "maker@example.com",
      displayName: "Shop Maker",
      expiresAt: "2027-12-12T00:00:00.000Z",
    };
    return Layer.succeed(Auth, {
      isConfigured: Effect.succeed(true),
      authenticateRequest: () =>
        Effect.succeed({
          _tag: "Authenticated" as const,
          user: resolvedUser,
          refreshCookieHeader: Option.none(),
        }),
      startGoogleOAuth: () =>
        Effect.succeed({
          redirectUrl: "https://accounts.google.com/o/oauth2/v2/auth",
          setCookieHeader: `${OAUTH_TX_COOKIE_NAME}=test; Path=/auth/google; HttpOnly`,
        }),
      handleGoogleCallback: () =>
        Effect.succeed({
          redirectUrl: "/",
          setCookies: [`${SESSION_COOKIE_NAME}=test; Path=/; HttpOnly`],
        }),
      logout: () =>
        Effect.succeed({
          clearCookieHeader: `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Max-Age=0`,
        }),
    });
  };
}
