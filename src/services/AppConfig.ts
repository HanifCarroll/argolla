import { Context, Effect, Layer, Option } from "effect";

import { APP_RECIPE } from "../config/recipe.ts";

export interface AppConfigShape {
  readonly siteOrigin: string;
  readonly googleClientId: Option.Option<string>;
  readonly googleClientSecret: Option.Option<string>;
  readonly sessionSecret: Option.Option<string>;
  readonly allowedEmails: ReadonlyArray<string>;
  readonly devAllowInsecure: boolean;
}

const toNonEmptyOption = (value: string | undefined): Option.Option<string> => {
  const trimmed = value?.trim();
  return trimmed ? Option.some(trimmed) : Option.none();
};

const parseAllowedEmails = (
  value: string | undefined
): ReadonlyArray<string> => {
  if (!value) return [];
  return value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
};

const readEnvRecord = async (): Promise<Record<string, string | undefined>> => {
  const mod: unknown = await import("cloudflare:workers").catch(() => null);
  if (typeof mod === "object" && mod !== null && "env" in mod) {
    const rawEnv = (mod as { readonly env?: unknown }).env;
    if (typeof rawEnv === "object" && rawEnv !== null) {
      return rawEnv as Record<string, string | undefined>;
    }
  }
  return {};
};

export interface AppConfigService {
  readonly current: Effect.Effect<AppConfigShape>;
}

export class AppConfig extends Context.Service<AppConfig, AppConfigService>()(
  "AppConfig"
) {
  static readonly testLayer = (
    overrides: Partial<AppConfigShape> = {}
  ): Layer.Layer<AppConfig> => {
    const defaults: AppConfigShape = {
      siteOrigin: APP_RECIPE.origin,
      googleClientId: Option.some("test-google-client-id"),
      googleClientSecret: Option.some("test-google-client-secret"),
      sessionSecret: Option.some("test-session-secret-32-chars-minimum"),
      allowedEmails: ["maker@example.com"],
      devAllowInsecure: false,
    };
    return Layer.succeed(AppConfig, {
      current: Effect.succeed({
        siteOrigin: overrides.siteOrigin ?? defaults.siteOrigin,
        googleClientId: overrides.googleClientId ?? defaults.googleClientId,
        googleClientSecret:
          overrides.googleClientSecret ?? defaults.googleClientSecret,
        sessionSecret: overrides.sessionSecret ?? defaults.sessionSecret,
        allowedEmails: overrides.allowedEmails ?? defaults.allowedEmails,
        devAllowInsecure:
          overrides.devAllowInsecure ?? defaults.devAllowInsecure,
      }),
    });
  };

  static readonly cloudflareLayer: Layer.Layer<AppConfig> = Layer.succeed(
    AppConfig,
    {
      current: Effect.promise(async () => {
        const env = await readEnvRecord();
        const origin = env.SITE_ORIGIN?.trim();
        return {
          siteOrigin: origin && origin.length > 0 ? origin : APP_RECIPE.origin,
          googleClientId: toNonEmptyOption(env.GOOGLE_CLIENT_ID),
          googleClientSecret: toNonEmptyOption(env.GOOGLE_CLIENT_SECRET),
          sessionSecret: toNonEmptyOption(env.SESSION_SECRET),
          allowedEmails: parseAllowedEmails(env.ALLOWED_EMAILS),
          devAllowInsecure: env.DEV_ALLOW_INSECURE === "true",
        };
      }),
    }
  );
}
