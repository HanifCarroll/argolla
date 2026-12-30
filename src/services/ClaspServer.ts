import { Effect, Layer, Option } from "effect";

import {
  COPY_ERRORS,
  formatNotFoundError,
  normalizeUserErrorMessage,
} from "../copy/esAr.ts";
import { RequestSessionUser } from "./Auth.ts";
import {
  ClaspActionError,
  ClaspClient,
  type WorkspaceSnapshot,
} from "./ClaspClient.ts";
import { Db } from "./Db.ts";

const toActionError = (cause: { readonly message: string }) =>
  new ClaspActionError({ message: normalizeUserErrorMessage(cause.message) });

export const ClaspClientServerLayer: Layer.Layer<ClaspClient, never, Db> =
  Layer.effect(
    ClaspClient,
    Effect.gen(function* () {
      const db = yield* Db;

      return {
        olderBuilds: (builtAt, id) =>
          db
            .listBuilds(30, { builtAt, id })
            .pipe(Effect.mapError(toActionError)),
        loadWorkspace: Effect.gen(function* () {
          const userOpt = yield* RequestSessionUser;
          const data = yield* db.getWorkspaceSnapshot.pipe(
            Effect.mapError(toActionError)
          );

          const snapshot: WorkspaceSnapshot = {
            user: Option.getOrNull(userOpt),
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
          return snapshot;
        }),

        loadMaterialHistory: (materialId) =>
          db.getMaterialHistory(materialId).pipe(
            Effect.map(({ priceHistory, movements }) => ({
              priceHistory,
              movements,
            })),
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        createMaterial: (payload) =>
          db.createMaterial(payload).pipe(Effect.mapError(toActionError)),

        updateMaterial: (payload) =>
          db
            .updateMaterial(payload.materialId, {
              name: payload.name,
              category: payload.category,
              supplierName: payload.supplierName,
              supplierCode: payload.supplierCode,
              unit: payload.unit,
              lowStockThresholdMillis: payload.lowStockThresholdMillis,
              currentUnitCostMicros: payload.currentUnitCostMicros,
              notes: payload.notes,
              photo: payload.photo,
            })
            .pipe(
              Effect.mapError(
                (failure) =>
                  new ClaspActionError({
                    message:
                      failure._tag === "NotFoundError"
                        ? formatNotFoundError(failure.entity)
                        : normalizeUserErrorMessage(failure.message),
                  })
              )
            ),

        deleteMaterial: (materialId) =>
          db.deleteMaterial(materialId).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        replaceAndDeleteMaterial: (payload) =>
          db
            .replaceAndDeleteMaterial(payload.materialId, {
              replacementMaterialId: payload.replacementMaterialId,
              designQuantities: payload.designQuantities,
            })
            .pipe(
              Effect.mapError(
                (failure) =>
                  new ClaspActionError({
                    message:
                      failure._tag === "NotFoundError"
                        ? formatNotFoundError(failure.entity)
                        : normalizeUserErrorMessage(failure.message),
                  })
              )
            ),

        addSupplier: (name) =>
          db.addSupplier(name).pipe(Effect.mapError(toActionError)),

        recordPurchase: (payload) =>
          db
            .recordPurchase(payload.materialId, {
              quantityMillis: payload.quantityMillis,
              totalCostMicros: payload.totalCostMicros,
              supplierName: payload.supplierName,
              notes: payload.notes,
            })
            .pipe(
              Effect.asVoid,
              Effect.mapError(
                (failure) =>
                  new ClaspActionError({
                    message:
                      failure._tag === "NotFoundError"
                        ? formatNotFoundError(failure.entity)
                        : normalizeUserErrorMessage(failure.message),
                  })
              )
            ),

        recordAdjustment: (payload) =>
          db
            .recordAdjustment(payload.materialId, {
              deltaQtyMillis: payload.deltaQtyMillis,
              notes: payload.notes,
            })
            .pipe(
              Effect.asVoid,
              Effect.mapError(
                (failure) =>
                  new ClaspActionError({
                    message:
                      failure._tag === "NotFoundError"
                        ? formatNotFoundError(failure.entity)
                        : normalizeUserErrorMessage(failure.message),
                  })
              )
            ),

        createDesign: (payload) =>
          db.createDesign(payload).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        updateDesign: (payload) =>
          db
            .updateDesign(payload.designId, {
              name: payload.name,
              sku: payload.sku,
              category: payload.category,
              wholesalePriceMicros: payload.wholesalePriceMicros,
              retailPriceMicros: payload.retailPriceMicros,
              notes: payload.notes,
            })
            .pipe(
              Effect.mapError(
                (failure) =>
                  new ClaspActionError({
                    message:
                      failure._tag === "NotFoundError"
                        ? formatNotFoundError(failure.entity)
                        : normalizeUserErrorMessage(failure.message),
                  })
              )
            ),

        addDesignPhotos: (payload) =>
          db.addDesignPhotos(payload.designId, payload.photos).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        deleteDesignPhoto: (payload) =>
          db.deleteDesignPhoto(payload.designId, payload.photoId).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        addDesignType: (name) =>
          db.addDesignType(name).pipe(Effect.mapError(toActionError)),

        saveRecipe: (payload) =>
          db.saveRecipe(payload.designId, payload.lines).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        computeBatchPlan: (targets) =>
          db.computeBatchPlan(targets).pipe(Effect.mapError(toActionError)),

        logBuild: (payload) =>
          db.logBuild(payload).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        voidBuild: (buildId) =>
          db.voidBuild(buildId).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message: (() => {
                    if (failure._tag === "NotFoundError")
                      return formatNotFoundError(failure.entity);
                    if (failure._tag === "BuildAlreadyVoidedError")
                      return COPY_ERRORS.buildAlreadyVoided;
                    return normalizeUserErrorMessage(failure.message);
                  })(),
                })
            )
          ),

        preparePhotoFile: () =>
          Effect.fail(
            new ClaspActionError({
              message: COPY_ERRORS.photoBrowserOnly,
            })
          ),

        preparePhotoFiles: () =>
          Effect.fail(
            new ClaspActionError({
              message: COPY_ERRORS.photoBrowserOnly,
            })
          ),

        listSales: (payload) =>
          db
            .listSales({
              limit: payload.limit,
              monthKey: payload.monthKey ?? undefined,
              channel: payload.channel ?? undefined,
              cursorSoldAt: payload.cursorSoldAt ?? undefined,
              cursorId: payload.cursorId ?? undefined,
            })
            .pipe(Effect.mapError(toActionError)),

        listExpenses: (payload) => {
          const opts: {
            monthKey?: string;
            limit?: number;
            cursorIncurredAt?: string;
            cursorId?: string;
          } = { limit: payload.limit };
          if (payload.monthKey !== null) opts.monthKey = payload.monthKey;
          if (payload.cursorIncurredAt !== null) {
            opts.cursorIncurredAt = payload.cursorIncurredAt;
          }
          if (payload.cursorId !== null) opts.cursorId = payload.cursorId;
          return db.listExpenses(opts).pipe(Effect.mapError(toActionError));
        },

        recordSale: (payload) =>
          db.recordSale(payload).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        voidSale: (saleId) =>
          db.voidSale(saleId).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message: (() => {
                    if (failure._tag === "NotFoundError")
                      return formatNotFoundError(failure.entity);
                    if (failure._tag === "SaleAlreadyVoidedError")
                      return "La venta ya fue anulada";
                    return normalizeUserErrorMessage(failure.message);
                  })(),
                })
            )
          ),

        adjustFinishedStock: (payload) =>
          db
            .adjustFinishedStock(payload.designId, {
              deltaQty: payload.deltaQty,
              notes: payload.notes,
            })
            .pipe(
              Effect.map((res) => res.design),
              Effect.mapError(
                (failure) =>
                  new ClaspActionError({
                    message:
                      failure._tag === "NotFoundError"
                        ? formatNotFoundError(failure.entity)
                        : normalizeUserErrorMessage(failure.message),
                  })
              )
            ),

        transferLocalStock: (payload) =>
          db.transferLocalStock(payload).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        createCommission: (payload) =>
          db.createCommission(payload).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        buildCommission: (commissionId) =>
          db.buildCommission(commissionId).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        deliverCommission: (payload) =>
          db
            .deliverCommission(payload.commissionId, {
              unitPriceMicros: payload.unitPriceMicros,
              notes: payload.notes,
            })
            .pipe(
              Effect.mapError(
                (failure) =>
                  new ClaspActionError({
                    message:
                      failure._tag === "NotFoundError"
                        ? formatNotFoundError(failure.entity)
                        : normalizeUserErrorMessage(failure.message),
                  })
              )
            ),

        cancelCommission: (commissionId) =>
          db.cancelCommission(commissionId).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        createExpense: (payload) =>
          db.createExpense(payload).pipe(Effect.mapError(toActionError)),

        voidExpense: (expenseId) =>
          db.voidExpense(expenseId).pipe(
            Effect.mapError(
              (failure) =>
                new ClaspActionError({
                  message:
                    failure._tag === "NotFoundError"
                      ? formatNotFoundError(failure.entity)
                      : normalizeUserErrorMessage(failure.message),
                })
            )
          ),

        signOut: Effect.void,
      };
    })
  );
