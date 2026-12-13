import { Context, Effect, Layer, Option } from "effect";

import { APP_RECIPE } from "../config/recipe.ts";
import type { VisionProvider } from "../domain/types.ts";

export interface AppConfigShape {
  readonly siteOrigin: string;
  readonly googleClientId: Option.Option<string>;
  readonly googleClientSecret: Option.Option<string>;
  readonly sessionSecret: Option.Option<string>;
  readonly allowedEmails: ReadonlyArray<string>;
  readonly visionProvider: VisionProvider;
  readonly visionModel: string;
  readonly openaiApiKey: Option.Option<string>;
  readonly geminiApiKey: Option.Option<string>;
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

const parseVisionProvider = (value: string | undefined): VisionProvider => {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "gemini") return "gemini";
  if (normalized === "openai") return "openai";
  if (normalized === "mock") return "mock";
  return "workers-ai";
};

const DEFAULT_VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";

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
      visionProvider: "mock",
      visionModel: "mock-vision-v1",
      openaiApiKey: Option.none(),
      geminiApiKey: Option.none(),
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
        visionProvider: overrides.visionProvider ?? defaults.visionProvider,
        visionModel: overrides.visionModel ?? defaults.visionModel,
        openaiApiKey: overrides.openaiApiKey ?? defaults.openaiApiKey,
        geminiApiKey: overrides.geminiApiKey ?? defaults.geminiApiKey,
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
        const visionModel = env.VISION_MODEL?.trim();
        return {
          siteOrigin: origin && origin.length > 0 ? origin : APP_RECIPE.origin,
          googleClientId: toNonEmptyOption(env.GOOGLE_CLIENT_ID),
          googleClientSecret: toNonEmptyOption(env.GOOGLE_CLIENT_SECRET),
          sessionSecret: toNonEmptyOption(env.SESSION_SECRET),
          allowedEmails: parseAllowedEmails(env.ALLOWED_EMAILS),
          visionProvider: parseVisionProvider(env.VISION_PROVIDER),
          visionModel:
            visionModel && visionModel.length > 0
              ? visionModel
              : DEFAULT_VISION_MODEL,
          openaiApiKey: toNonEmptyOption(env.OPENAI_API_KEY),
          geminiApiKey: toNonEmptyOption(env.GEMINI_API_KEY),
          devAllowInsecure: env.DEV_ALLOW_INSECURE === "true",
        };
      }),
    }
  );
}
