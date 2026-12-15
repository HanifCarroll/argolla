import { Context, Effect, Layer, Option, Schema } from "effect";

import {
  toQtyMillis,
  type Material,
  type VisionEstimateLine,
  type VisionEstimateResult,
} from "../domain/types.ts";
import { AppConfig } from "./AppConfig.ts";

export class VisionEstimatorError extends Schema.TaggedError<
  VisionEstimatorError,
  { readonly brand: unique symbol }
>()("VisionEstimatorError", {
  message: Schema.String,
}) {}

export interface VisionEstimateInput {
  readonly imageBase64: string;
  readonly mimeType: string;
  readonly catalog: ReadonlyArray<Material>;
}

export interface VisionEstimatorService {
  readonly estimateFromPhoto: (
    input: VisionEstimateInput
  ) => Effect.Effect<VisionEstimateResult, VisionEstimatorError>;
}

const RawVisionResponseSchema = Schema.Struct({
  notes: Schema.optional(Schema.String),
  items: Schema.Array(
    Schema.Struct({
      materialId: Schema.optional(Schema.NullOr(Schema.String)),
      materialName: Schema.optional(Schema.String),
      estimatedQty: Schema.Finite,
      confidence: Schema.optional(Schema.Finite),
      reasoning: Schema.optional(Schema.String),
    })
  ),
});

const decodeRawVision = Schema.decodeUnknownSync(RawVisionResponseSchema);

const readAiBinding = async (): Promise<Ai | null> => {
  const mod: unknown = await import("cloudflare:workers").catch(() => null);
  if (typeof mod === "object" && mod !== null && "env" in mod) {
    const rawEnv = (mod as { readonly env?: unknown }).env;
    if (typeof rawEnv === "object" && rawEnv !== null && "AI" in rawEnv) {
      return (rawEnv as { readonly AI?: Ai }).AI ?? null;
    }
  }
  return null;
};

const extractJsonObject = (text: string): unknown => {
  const trimmed = text.trim();
  const fenceStart = trimmed.indexOf("{");
  const fenceEnd = trimmed.lastIndexOf("}");
  if (fenceStart === -1 || fenceEnd <= fenceStart) {
    throw new Error("Vision model response did not include JSON");
  }
  return JSON.parse(trimmed.slice(fenceStart, fenceEnd + 1)) as unknown;
};

const buildPrompt = (catalog: ReadonlyArray<Material>): string => {
  const compactCatalog = catalog.slice(0, 80).map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    unit: m.unit,
    supplierCode: m.supplierCode,
  }));

  return [
    "You are estimating raw materials visible in a handmade accessory photo (necklace, bracelet, earrings, or charm).",
    "Match items ONLY against the provided shop Material catalog whenever possible, and estimate quantities in each material's exact unit (`pcs`, `cm`, or `g`).",
    "Return strictly valid JSON with no markdown outside the JSON object:",
    '{ "notes": "short summary", "items": [{ "materialId": "<id or null>", "materialName": "<name>", "estimatedQty": 1, "confidence": 0.85, "reasoning": "short visual count note" }] }',
    "Catalog JSON:",
    JSON.stringify(compactCatalog),
  ].join("\n");
};

const mapModelJsonToResult = (
  rawText: string,
  catalog: ReadonlyArray<Material>,
  provider: VisionEstimateResult["provider"],
  model: string
): VisionEstimateResult => {
  const parsed = decodeRawVision(extractJsonObject(rawText));
  const byId = new Map(catalog.map((m) => [m.id, m]));
  const lines: Array<VisionEstimateLine> = [];

  for (const item of parsed.items) {
    if (!Number.isFinite(item.estimatedQty) || item.estimatedQty <= 0) {
      continue;
    }
    const matched = item.materialId ? byId.get(item.materialId) : undefined;
    lines.push({
      materialId: matched ? matched.id : null,
      materialName: matched
        ? matched.name
        : (item.materialName?.trim() ?? "Unmatched supply"),
      unit: matched ? matched.unit : "pcs",
      estimatedQtyMillis: Math.max(1, toQtyMillis(item.estimatedQty)),
      confidence: Math.max(0, Math.min(1, item.confidence ?? 0.5)),
      reasoning: item.reasoning?.trim() ?? "",
    });
  }

  return {
    provider,
    model,
    notes: parsed.notes?.trim() ?? "",
    lines,
  };
};

const runDeterministicMock = (
  catalog: ReadonlyArray<Material>,
  model: string
): VisionEstimateResult => {
  const picked = catalog.slice(0, 3);
  const lines: Array<VisionEstimateLine> = picked.map((m, idx) => ({
    materialId: m.id,
    materialName: m.name,
    unit: m.unit,
    estimatedQtyMillis: (() => {
      if (m.unit === "cm") return 38_000;
      if (m.unit === "g") return 4000;
      if (m.unit === "strand") return 1000;
      return idx === 0 ? 36_000 : 1000;
    })(),
    confidence: 0.86 - idx * 0.08,
    reasoning: "Deterministic preview estimate from catalog match",
  }));

  return {
    provider: "mock",
    model,
    notes:
      catalog.length === 0
        ? "Add materials to your catalog before running a photo check."
        : "Mock Vision Check preview matched against your active catalog.",
    lines,
  };
};

const cleanBase64 = (input: string): string => {
  const comma = input.indexOf(",");
  return comma === -1 ? input.trim() : input.slice(comma + 1).trim();
};

export class VisionEstimator extends Context.Service<
  VisionEstimator,
  VisionEstimatorService
>()("VisionEstimator") {
  static readonly cloudflareLayer: Layer.Layer<
    VisionEstimator,
    never,
    AppConfig
  > = Layer.effect(
    VisionEstimator,
    Effect.gen(function* () {
      const appConfig = yield* AppConfig;

      return {
        estimateFromPhoto: ({ imageBase64, mimeType, catalog }) =>
          Effect.gen(function* () {
            const cfg = yield* appConfig.current;
            const rawBase64 = cleanBase64(imageBase64);
            if (rawBase64.length === 0) {
              return yield* new VisionEstimatorError({
                message: "Photo payload is empty",
              });
            }

            if (cfg.visionProvider === "mock") {
              return runDeterministicMock(catalog, cfg.visionModel);
            }

            const prompt = buildPrompt(catalog);
            const dataUrl = `data:${mimeType};base64,${rawBase64}`;

            if (cfg.visionProvider === "gemini") {
              if (Option.isNone(cfg.geminiApiKey)) {
                return yield* new VisionEstimatorError({
                  message:
                    "GEMINI_API_KEY must be set when VISION_PROVIDER=gemini",
                });
              }
              const geminiModel = cfg.visionModel.startsWith("@cf/")
                ? "gemini-2.5-flash"
                : cfg.visionModel;
              const apiKey = cfg.geminiApiKey.value;
              const rawText = yield* Effect.tryPromise({
                try: async () => {
                  const res = await fetch(
                    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
                    {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({
                        contents: [
                          {
                            parts: [
                              { text: prompt },
                              {
                                inline_data: {
                                  mime_type: mimeType,
                                  data: rawBase64,
                                },
                              },
                            ],
                          },
                        ],
                      }),
                    }
                  );
                  if (!res.ok) {
                    throw new Error(`Gemini vision failed (${res.status})`);
                  }
                  const data = (await res.json()) as {
                    readonly candidates?: ReadonlyArray<{
                      readonly content?: {
                        readonly parts?: ReadonlyArray<{
                          readonly text?: string;
                        }>;
                      };
                    }>;
                  };
                  return (
                    data.candidates?.[0]?.content?.parts
                      ?.map((p) => p.text ?? "")
                      .join("") ?? ""
                  );
                },
                catch: (cause) =>
                  new VisionEstimatorError({
                    message:
                      cause instanceof Error ? cause.message : String(cause),
                  }),
              });
              return yield* Effect.try({
                try: () =>
                  mapModelJsonToResult(rawText, catalog, "gemini", geminiModel),
                catch: (cause) =>
                  new VisionEstimatorError({
                    message:
                      cause instanceof Error ? cause.message : String(cause),
                  }),
              });
            }

            if (cfg.visionProvider === "openai") {
              if (Option.isNone(cfg.openaiApiKey)) {
                return yield* new VisionEstimatorError({
                  message:
                    "OPENAI_API_KEY must be set when VISION_PROVIDER=openai",
                });
              }
              const openaiModel = cfg.visionModel.startsWith("@cf/")
                ? "gpt-4o-mini"
                : cfg.visionModel;
              const apiKey = cfg.openaiApiKey.value;
              const rawText = yield* Effect.tryPromise({
                try: async () => {
                  const res = await fetch(
                    "https://api.openai.com/v1/chat/completions",
                    {
                      method: "POST",
                      headers: {
                        "content-type": "application/json",
                        authorization: `Bearer ${apiKey}`,
                      },
                      body: JSON.stringify({
                        model: openaiModel,
                        response_format: { type: "json_object" },
                        messages: [
                          {
                            role: "user",
                            content: [
                              { type: "text", text: prompt },
                              {
                                type: "image_url",
                                image_url: { url: dataUrl },
                              },
                            ],
                          },
                        ],
                      }),
                    }
                  );
                  if (!res.ok) {
                    throw new Error(`OpenAI vision failed (${res.status})`);
                  }
                  const data = (await res.json()) as {
                    readonly choices?: ReadonlyArray<{
                      readonly message?: { readonly content?: string };
                    }>;
                  };
                  return data.choices?.[0]?.message?.content ?? "";
                },
                catch: (cause) =>
                  new VisionEstimatorError({
                    message:
                      cause instanceof Error ? cause.message : String(cause),
                  }),
              });
              return yield* Effect.try({
                try: () =>
                  mapModelJsonToResult(rawText, catalog, "openai", openaiModel),
                catch: (cause) =>
                  new VisionEstimatorError({
                    message:
                      cause instanceof Error ? cause.message : String(cause),
                  }),
              });
            }

            const aiBinding = yield* Effect.promise(
              async () => await readAiBinding()
            );
            if (!aiBinding) {
              return yield* new VisionEstimatorError({
                message:
                  "Cloudflare Workers AI binding (AI) is not available in this runtime",
              });
            }

            const rawText = yield* Effect.tryPromise({
              try: async () => {
                const response = await aiBinding.run(
                  "@cf/meta/llama-3.2-11b-vision-instruct",
                  {
                    messages: [
                      {
                        role: "user",
                        content: [
                          { type: "text", text: prompt },
                          { type: "image_url", image_url: { url: dataUrl } },
                        ],
                      },
                    ],
                    max_tokens: 800,
                    temperature: 0.1,
                  }
                );
                return typeof response === "object" &&
                  response !== null &&
                  "response" in response &&
                  typeof response.response === "string"
                  ? response.response
                  : "";
              },
              catch: (cause) =>
                new VisionEstimatorError({
                  message:
                    cause instanceof Error ? cause.message : String(cause),
                }),
            });

            return yield* Effect.try({
              try: () =>
                mapModelJsonToResult(
                  rawText,
                  catalog,
                  "workers-ai",
                  cfg.visionModel
                ),
              catch: (cause) =>
                new VisionEstimatorError({
                  message:
                    cause instanceof Error ? cause.message : String(cause),
                }),
            });
          }),
      };
    })
  );

  static readonly testLayer = (
    override?: VisionEstimateResult
  ): Layer.Layer<VisionEstimator> =>
    Layer.succeed(VisionEstimator, {
      estimateFromPhoto: ({ catalog }) =>
        Effect.succeed(override ?? runDeterministicMock(catalog, "mock-v1")),
    });
}
