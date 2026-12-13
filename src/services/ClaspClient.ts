import { Command } from "@effect/ui";
import { Context, Effect, Layer, Schema } from "effect";

import {
  BatchPlanResultSchema,
  BuildRecordSchema,
  DesignCategorySchema,
  DesignForecastSchema,
  DesignWithRecipeSchema,
  MaterialCategorySchema,
  MaterialPriceHistorySchema,
  MaterialSchema,
  MaterialUnitSchema,
  SessionUserSchema,
  StockMovementSchema,
  VisionBenchmarkRecordSchema,
  VisionBenchmarkSummarySchema,
  VisionEstimateResultSchema,
  VisionProviderSchema,
  type BatchPlanResult,
  type BuildRecord,
  type DesignCategory,
  type DesignWithRecipe,
  type Material,
  type MaterialCategory,
  type MaterialPriceHistory,
  type MaterialUnit,
  type StockMovement,
  type VisionBenchmarkRecord,
  type VisionEstimateResult,
  type VisionProvider,
} from "../domain/types.ts";

export class ClaspActionError extends Schema.TaggedError<
  ClaspActionError,
  { readonly brand: unique symbol }
>()("ClaspActionError", {
  message: Schema.String,
}) {}

export const WorkspaceSnapshotSchema = Schema.Struct({
  user: Schema.NullOr(SessionUserSchema),
  materials: Schema.Array(MaterialSchema),
  designs: Schema.Array(DesignWithRecipeSchema),
  forecasts: Schema.Array(DesignForecastSchema),
  lowStockMaterials: Schema.Array(MaterialSchema),
  recentBuilds: Schema.Array(BuildRecordSchema),
  benchmarkSummary: VisionBenchmarkSummarySchema,
  benchmarks: Schema.Array(VisionBenchmarkRecordSchema),
});
export type WorkspaceSnapshot = typeof WorkspaceSnapshotSchema.Type;

export const WorkspaceCommandResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    snapshot: WorkspaceSnapshotSchema,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type WorkspaceCommandResult = typeof WorkspaceCommandResultSchema.Type;

export const MaterialHistoryResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    materialId: Schema.String,
    priceHistory: Schema.Array(MaterialPriceHistorySchema),
    movements: Schema.Array(StockMovementSchema),
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type MaterialHistoryCommandResult =
  typeof MaterialHistoryResultSchema.Type;

export const SimpleMutationResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    message: Schema.String,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type SimpleMutationResult = typeof SimpleMutationResultSchema.Type;

export const BatchPlanCommandResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    plan: BatchPlanResultSchema,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type BatchPlanCommandResult = typeof BatchPlanCommandResultSchema.Type;

export const PreparedPhotoResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    fileName: Schema.String,
    mimeType: Schema.String,
    imageBase64: Schema.String,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type PreparedPhotoResult = typeof PreparedPhotoResultSchema.Type;

export const VisionEstimateCommandResultSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    estimate: VisionEstimateResultSchema,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
  }),
]);
export type VisionEstimateCommandResult =
  typeof VisionEstimateCommandResultSchema.Type;

export interface CreateMaterialPayload {
  readonly name: string;
  readonly category: MaterialCategory;
  readonly supplierName: string;
  readonly supplierCode: string;
  readonly unit: MaterialUnit;
  readonly stockQtyMillis: number;
  readonly lowStockThresholdMillis: number;
  readonly currentUnitCostMicros: number;
  readonly notes: string;
}

export interface RecordPurchasePayload {
  readonly materialId: string;
  readonly quantityMillis: number;
  readonly totalCostMicros: number;
  readonly supplierName: string;
  readonly notes: string;
}

export interface RecordAdjustmentPayload {
  readonly materialId: string;
  readonly deltaQtyMillis: number;
  readonly notes: string;
}

export interface CreateDesignPayload {
  readonly name: string;
  readonly sku: string;
  readonly category: DesignCategory;
  readonly retailPriceMicros: number | null;
  readonly notes: string;
}

export interface SaveRecipePayload {
  readonly designId: string;
  readonly lines: ReadonlyArray<{
    readonly materialId: string;
    readonly qtyPerUnitMillis: number;
    readonly notes: string;
  }>;
}

export interface SaveBenchmarkPayload {
  readonly designId: string | null;
  readonly designName: string;
  readonly provider: VisionProvider;
  readonly model: string;
  readonly notes: string;
  readonly lines: ReadonlyArray<{
    readonly materialId: string | null;
    readonly materialName: string;
    readonly unit: MaterialUnit;
    readonly estimatedQtyMillis: number;
    readonly actualQtyMillis: number;
    readonly confidence: number;
    readonly reasoning: string;
  }>;
}

export interface ClaspClientService {
  readonly loadWorkspace: Effect.Effect<WorkspaceSnapshot, ClaspActionError>;
  readonly loadMaterialHistory: (materialId: string) => Effect.Effect<
    {
      readonly priceHistory: ReadonlyArray<MaterialPriceHistory>;
      readonly movements: ReadonlyArray<StockMovement>;
    },
    ClaspActionError
  >;
  readonly createMaterial: (
    payload: CreateMaterialPayload
  ) => Effect.Effect<Material, ClaspActionError>;
  readonly recordPurchase: (
    payload: RecordPurchasePayload
  ) => Effect.Effect<void, ClaspActionError>;
  readonly recordAdjustment: (
    payload: RecordAdjustmentPayload
  ) => Effect.Effect<void, ClaspActionError>;
  readonly createDesign: (
    payload: CreateDesignPayload
  ) => Effect.Effect<DesignWithRecipe, ClaspActionError>;
  readonly saveRecipe: (
    payload: SaveRecipePayload
  ) => Effect.Effect<DesignWithRecipe, ClaspActionError>;
  readonly computeBatchPlan: (
    targets: ReadonlyArray<{
      readonly designId: string;
      readonly desiredQty: number;
    }>
  ) => Effect.Effect<BatchPlanResult, ClaspActionError>;
  readonly logBuild: (payload: {
    readonly designId: string;
    readonly quantityBuilt: number;
    readonly notes: string;
  }) => Effect.Effect<BuildRecord, ClaspActionError>;
  readonly voidBuild: (
    buildId: string
  ) => Effect.Effect<BuildRecord, ClaspActionError>;
  readonly preparePhotoFile: (file: File) => Effect.Effect<
    {
      readonly fileName: string;
      readonly mimeType: string;
      readonly imageBase64: string;
    },
    ClaspActionError
  >;
  readonly estimateVision: (payload: {
    readonly imageBase64: string;
    readonly mimeType: string;
    readonly designId: string | null;
  }) => Effect.Effect<VisionEstimateResult, ClaspActionError>;
  readonly saveVisionBenchmark: (
    payload: SaveBenchmarkPayload
  ) => Effect.Effect<VisionBenchmarkRecord, ClaspActionError>;
  readonly signOut: Effect.Effect<void, ClaspActionError>;
}

const fetchJson = async <A>(url: string, init?: RequestInit): Promise<A> => {
  const res = await fetch(url, init);
  if (res.status === 401 && typeof window !== "undefined") {
    window.location.assign("/login");
    throw new Error("Session expired. Redirecting to sign in.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      readonly message?: string;
      readonly error?: string;
    } | null;
    throw new Error(
      body?.message ?? body?.error ?? `Request failed (${res.status})`
    );
  }
  return (await res.json()) as A;
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }
  return btoa(binary);
};

const readAndResizeImageFile = async (
  file: File
): Promise<{
  readonly fileName: string;
  readonly mimeType: string;
  readonly imageBase64: string;
}> => {
  const buffer = await file.arrayBuffer();
  const rawMime = file.type || "image/jpeg";
  const rawDataUrl = `data:${rawMime};base64,${bytesToBase64(new Uint8Array(buffer))}`;

  if (
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function" ||
    file.size < 250_000
  ) {
    return {
      fileName: file.name,
      mimeType: rawMime,
      imageBase64: rawDataUrl,
    };
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return {
        fileName: file.name,
        mimeType: rawMime,
        imageBase64: rawDataUrl,
      };
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const resized = canvas.toDataURL("image/jpeg", 0.82);
    return {
      fileName: file.name,
      mimeType: "image/jpeg",
      imageBase64: resized,
    };
  } catch {
    return {
      fileName: file.name,
      mimeType: rawMime,
      imageBase64: rawDataUrl,
    };
  }
};

export const EMPTY_WORKSPACE: WorkspaceSnapshot = {
  user: null,
  materials: [],
  designs: [],
  forecasts: [],
  lowStockMaterials: [],
  recentBuilds: [],
  benchmarkSummary: {
    totalBenchmarks: 0,
    verifiedCount: 0,
    avgExactMatchPct: null,
    avgMapePct: null,
    avgRecallPct: null,
    avgPrecisionPct: null,
  },
  benchmarks: [],
};

export class ClaspClient extends Context.Service<
  ClaspClient,
  ClaspClientService
>()("ClaspClient") {
  static readonly browserLayer: Layer.Layer<ClaspClient> = Layer.succeed(
    ClaspClient,
    {
      loadWorkspace: Effect.tryPromise({
        try: async () => await fetchJson<WorkspaceSnapshot>("/api/workspace"),
        catch: (cause) =>
          new ClaspActionError({
            message: cause instanceof Error ? cause.message : String(cause),
          }),
      }),

      loadMaterialHistory: (materialId) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<{
              readonly priceHistory: ReadonlyArray<MaterialPriceHistory>;
              readonly movements: ReadonlyArray<StockMovement>;
            }>(`/api/materials/${encodeURIComponent(materialId)}/history`),
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      createMaterial: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<Material>("/api/materials", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      recordPurchase: (payload) =>
        Effect.tryPromise({
          try: async () => {
            await fetchJson(
              `/api/materials/${encodeURIComponent(payload.materialId)}/purchases`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  quantityMillis: payload.quantityMillis,
                  totalCostMicros: payload.totalCostMicros,
                  supplierName: payload.supplierName,
                  notes: payload.notes,
                }),
              }
            );
          },
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      recordAdjustment: (payload) =>
        Effect.tryPromise({
          try: async () => {
            await fetchJson(
              `/api/materials/${encodeURIComponent(payload.materialId)}/adjustments`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  deltaQtyMillis: payload.deltaQtyMillis,
                  notes: payload.notes,
                }),
              }
            );
          },
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      createDesign: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<DesignWithRecipe>("/api/designs", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      saveRecipe: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<DesignWithRecipe>(
              `/api/designs/${encodeURIComponent(payload.designId)}/recipe`,
              {
                method: "PUT",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ lines: payload.lines }),
              }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      computeBatchPlan: (targets) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<BatchPlanResult>("/api/forecast/plan", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ targets }),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      logBuild: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<BuildRecord>("/api/builds", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      voidBuild: (buildId) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<BuildRecord>(
              `/api/builds/${encodeURIComponent(buildId)}/void`,
              { method: "POST" }
            ),
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      preparePhotoFile: (file) =>
        Effect.tryPromise({
          try: async () => await readAndResizeImageFile(file),
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      estimateVision: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<VisionEstimateResult>("/api/vision/estimate", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      saveVisionBenchmark: (payload) =>
        Effect.tryPromise({
          try: async () =>
            await fetchJson<VisionBenchmarkRecord>("/api/vision/benchmarks", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          catch: (cause) =>
            new ClaspActionError({
              message: cause instanceof Error ? cause.message : String(cause),
            }),
        }),

      signOut: Effect.tryPromise({
        try: async () => {
          await fetch("/auth/logout", {
            method: "POST",
            headers: { accept: "application/json" },
          });
          if (typeof window !== "undefined") {
            window.location.assign("/login");
          }
        },
        catch: (cause) =>
          new ClaspActionError({
            message: cause instanceof Error ? cause.message : String(cause),
          }),
      }),
    }
  );

  static readonly testLayer = (
    initial: Partial<WorkspaceSnapshot> = {}
  ): Layer.Layer<ClaspClient> => {
    const snapshot: WorkspaceSnapshot = {
      ...EMPTY_WORKSPACE,
      user: {
        email: "maker@example.com",
        displayName: "Shop Maker",
        expiresAt: "2027-12-12T00:00:00.000Z",
      },
      ...initial,
    };

    return Layer.succeed(ClaspClient, {
      loadWorkspace: Effect.succeed(snapshot),
      loadMaterialHistory: () =>
        Effect.succeed({ priceHistory: [], movements: [] }),
      createMaterial: (payload) =>
        Effect.succeed({
          id: "mat-test-new",
          name: payload.name,
          category: payload.category,
          supplierName: payload.supplierName,
          supplierCode: payload.supplierCode,
          unit: payload.unit,
          stockQtyMillis: payload.stockQtyMillis,
          lowStockThresholdMillis: payload.lowStockThresholdMillis,
          currentUnitCostMicros: payload.currentUnitCostMicros,
          currency: "ARS",
          notes: payload.notes,
          createdAt: "2026-12-13T00:00:00.000Z",
          updatedAt: "2026-12-13T00:00:00.000Z",
          archivedAt: null,
        }),
      recordPurchase: () => Effect.void,
      recordAdjustment: () => Effect.void,
      createDesign: (payload) =>
        Effect.succeed({
          design: {
            id: "des-test-new",
            name: payload.name,
            sku: payload.sku,
            category: payload.category,
            retailPriceMicros: payload.retailPriceMicros,
            notes: payload.notes,
            createdAt: "2026-12-13T00:00:00.000Z",
            updatedAt: "2026-12-13T00:00:00.000Z",
            archivedAt: null,
          },
          recipe: [],
          unitCostMicros: 0,
          canBuild: 0,
        }),
      saveRecipe: (payload) =>
        Effect.succeed({
          design: {
            id: payload.designId,
            name: "Updated Design",
            sku: "",
            category: "necklace",
            retailPriceMicros: null,
            notes: "",
            createdAt: "2026-12-13T00:00:00.000Z",
            updatedAt: "2026-12-13T00:00:00.000Z",
            archivedAt: null,
          },
          recipe: payload.lines.map((l) => ({
            designId: payload.designId,
            materialId: l.materialId,
            qtyPerUnitMillis: l.qtyPerUnitMillis,
            notes: l.notes,
          })),
          unitCostMicros: 0,
          canBuild: 0,
        }),
      computeBatchPlan: () =>
        Effect.succeed({
          canFulfillAll: true,
          totalBuildCostMicros: 0,
          totalEstimatedRestockCostMicros: 0,
          shortfalls: [],
        }),
      logBuild: (payload) =>
        Effect.succeed({
          id: "bld-test-1",
          designId: payload.designId,
          designName: "Test Design",
          quantityBuilt: payload.quantityBuilt,
          totalCostMicros: 50_000,
          status: "active",
          notes: payload.notes,
          builtAt: "2026-12-13T00:00:00.000Z",
          voidedAt: null,
          snapshots: [],
        }),
      voidBuild: (buildId) =>
        Effect.succeed({
          id: buildId,
          designId: "des-test-1",
          designName: "Test Design",
          quantityBuilt: 1,
          totalCostMicros: 50_000,
          status: "voided",
          notes: "",
          builtAt: "2026-12-13T00:00:00.000Z",
          voidedAt: "2026-12-13T00:05:00.000Z",
          snapshots: [],
        }),
      preparePhotoFile: (file) =>
        Effect.succeed({
          fileName: file.name,
          mimeType: file.type || "image/jpeg",
          imageBase64: "data:image/jpeg;base64,dGVzdA==",
        }),
      estimateVision: () =>
        Effect.succeed({
          provider: "mock",
          model: "mock-v1",
          notes: "Mock test vision result",
          lines: [],
        }),
      saveVisionBenchmark: (payload) =>
        Effect.succeed({
          id: "vb-test-1",
          designId: payload.designId,
          designName: payload.designName,
          provider: payload.provider,
          model: payload.model,
          status: "verified",
          overallExactMatchPct: 100,
          overallMapePct: 0,
          recallPct: 100,
          precisionPct: 100,
          estimatedCostMicros: 0,
          actualCostMicros: 0,
          notes: payload.notes,
          createdAt: "2026-12-13T00:00:00.000Z",
          lines: [],
        }),
      signOut: Effect.void,
    });
  };
}

export class LoadWorkspaceCommand extends Command.Service<LoadWorkspaceCommand>()(
  "argolla/LoadWorkspace",
  { args: {}, success: WorkspaceCommandResultSchema }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return () =>
        Effect.match(client.loadWorkspace, {
          onSuccess: (snapshot) => ({ ok: true as const, snapshot }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class LoadMaterialHistoryCommand extends Command.Service<LoadMaterialHistoryCommand>()(
  "argolla/LoadMaterialHistory",
  {
    args: { materialId: Schema.String },
    success: MaterialHistoryResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ materialId }) =>
        Effect.match(client.loadMaterialHistory(materialId), {
          onSuccess: ({ priceHistory, movements }) => ({
            ok: true as const,
            materialId,
            priceHistory: [...priceHistory],
            movements: [...movements],
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class CreateMaterialCommand extends Command.Service<CreateMaterialCommand>()(
  "argolla/CreateMaterial",
  {
    args: {
      name: Schema.String,
      category: MaterialCategorySchema,
      supplierName: Schema.String,
      supplierCode: Schema.String,
      unit: MaterialUnitSchema,
      stockQtyMillis: Schema.Finite,
      lowStockThresholdMillis: Schema.Finite,
      currentUnitCostMicros: Schema.Finite,
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.createMaterial(payload), {
          onSuccess: (m) => ({
            ok: true as const,
            message: `Insumo «${m.name}» guardado.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class RecordPurchaseCommand extends Command.Service<RecordPurchaseCommand>()(
  "argolla/RecordPurchase",
  {
    args: {
      materialId: Schema.String,
      quantityMillis: Schema.Finite,
      totalCostMicros: Schema.Finite,
      supplierName: Schema.String,
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.recordPurchase(payload), {
          onSuccess: () => ({
            ok: true as const,
            message: "¡Compra guardada! Stock y precio actualizados.",
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class RecordAdjustmentCommand extends Command.Service<RecordAdjustmentCommand>()(
  "argolla/RecordAdjustment",
  {
    args: {
      materialId: Schema.String,
      deltaQtyMillis: Schema.Finite,
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.recordAdjustment(payload), {
          onSuccess: () => ({
            ok: true as const,
            message: "Stock actualizado.",
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class CreateDesignCommand extends Command.Service<CreateDesignCommand>()(
  "argolla/CreateDesign",
  {
    args: {
      name: Schema.String,
      sku: Schema.String,
      category: DesignCategorySchema,
      retailPriceMicros: Schema.NullOr(Schema.Finite),
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.createDesign(payload), {
          onSuccess: (d) => ({
            ok: true as const,
            message: `Modelo «${d.design.name}» guardado.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class SaveRecipeCommand extends Command.Service<SaveRecipeCommand>()(
  "argolla/SaveRecipe",
  {
    args: {
      designId: Schema.String,
      lines: Schema.Array(
        Schema.Struct({
          materialId: Schema.String,
          qtyPerUnitMillis: Schema.Finite,
          notes: Schema.String,
        })
      ),
    },
    success: SimpleMutationResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.saveRecipe(payload), {
          onSuccess: (d) => ({
            ok: true as const,
            message: `Receta de «${d.design.name}» guardada.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class ComputeBatchPlanCommand extends Command.Service<ComputeBatchPlanCommand>()(
  "argolla/ComputeBatchPlan",
  {
    args: {
      targets: Schema.Array(
        Schema.Struct({
          designId: Schema.String,
          desiredQty: Schema.Finite,
        })
      ),
    },
    success: BatchPlanCommandResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ targets }) =>
        Effect.match(client.computeBatchPlan(targets), {
          onSuccess: (plan) => ({ ok: true as const, plan }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class LogBuildCommand extends Command.Service<LogBuildCommand>()(
  "argolla/LogBuild",
  {
    args: {
      designId: Schema.String,
      quantityBuilt: Schema.Finite,
      notes: Schema.String,
    },
    success: SimpleMutationResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.logBuild(payload), {
          onSuccess: (build) => ({
            ok: true as const,
            message: `¡Listo! Descontamos ${build.quantityBuilt} × ${build.designName}.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class VoidBuildCommand extends Command.Service<VoidBuildCommand>()(
  "argolla/VoidBuild",
  {
    args: { buildId: Schema.String },
    success: SimpleMutationResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ buildId }) =>
        Effect.match(client.voidBuild(buildId), {
          onSuccess: (build) => ({
            ok: true as const,
            message: `Deshecho: devolvimos los insumos de «${build.designName}» al stock.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class PreparePhotoFileCommand extends Command.Service<PreparePhotoFileCommand>()(
  "argolla/PreparePhotoFile",
  {
    args: {
      file: Schema.declare((input): input is File => input instanceof File),
    },
    success: PreparedPhotoResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return ({ file }) =>
        Effect.match(client.preparePhotoFile(file), {
          onSuccess: (prepared) => ({ ok: true as const, ...prepared }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class EstimateVisionCommand extends Command.Service<EstimateVisionCommand>()(
  "argolla/EstimateVision",
  {
    args: {
      imageBase64: Schema.String,
      mimeType: Schema.String,
      designId: Schema.NullOr(Schema.String),
    },
    success: VisionEstimateCommandResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.estimateVision(payload), {
          onSuccess: (estimate) => ({ ok: true as const, estimate }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class SaveVisionBenchmarkCommand extends Command.Service<SaveVisionBenchmarkCommand>()(
  "argolla/SaveVisionBenchmark",
  {
    args: {
      designId: Schema.NullOr(Schema.String),
      designName: Schema.String,
      provider: VisionProviderSchema,
      model: Schema.String,
      notes: Schema.String,
      lines: Schema.Array(
        Schema.Struct({
          materialId: Schema.NullOr(Schema.String),
          materialName: Schema.String,
          unit: MaterialUnitSchema,
          estimatedQtyMillis: Schema.Finite,
          actualQtyMillis: Schema.Finite,
          confidence: Schema.Finite,
          reasoning: Schema.String,
        })
      ),
    },
    success: SimpleMutationResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return (payload) =>
        Effect.match(client.saveVisionBenchmark(payload), {
          onSuccess: (bench) => ({
            ok: true as const,
            message: `Prueba de «${bench.designName}» guardada.`,
          }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export class SignOutCommand extends Command.Service<SignOutCommand>()(
  "argolla/SignOut",
  {
    args: {},
    success: SimpleMutationResultSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ClaspClient;
      return () =>
        Effect.match(client.signOut, {
          onSuccess: () => ({ ok: true as const, message: "Cerraste sesión." }),
          onFailure: (err) => ({ ok: false as const, message: err.message }),
        });
    })
  );
}

export const ClaspCommandsLayer = Layer.mergeAll(
  LoadWorkspaceCommand.layer,
  LoadMaterialHistoryCommand.layer,
  CreateMaterialCommand.layer,
  RecordPurchaseCommand.layer,
  RecordAdjustmentCommand.layer,
  CreateDesignCommand.layer,
  SaveRecipeCommand.layer,
  ComputeBatchPlanCommand.layer,
  LogBuildCommand.layer,
  VoidBuildCommand.layer,
  PreparePhotoFileCommand.layer,
  EstimateVisionCommand.layer,
  SaveVisionBenchmarkCommand.layer,
  SignOutCommand.layer
);
