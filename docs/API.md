# HTTP API Contract

All `/api/*` endpoints (except `GET /api/health`) require a valid `warehouse_session` cookie (or explicit localhost `DEV_ALLOW_INSECURE=true`). Mutating endpoints (`POST`, `PUT`, `PATCH`, `DELETE`) enforce same-origin checks (`Sec-Fetch-Site` / `Origin` / `Referer`).

Quantities on the wire use integer `qtyMillis` (`1000 = 1.000` unit) and costs use integer `costMicros` (`10000 = $1.0000`) to guarantee zero floating-point drift end to end. Finished stock and sale quantities use integer unit counts.

## System & Auth

- `GET /api/health` → `200 { ok, runtime, dbOk, authConfigured }`
- `GET /api/me` → `200 { email, displayName, expiresAt } | null`
- `GET /api/workspace` → `200 { user, serverNowIso, materials, designs, customDesignTypes, suppliers, forecasts, lowStockMaterials, recentBuilds, sales, salesHasMore, salesMonthlyRollups, salesDesignTotals, salesDailyProfitSeries, expensesDailySeries, expensesMonthlyRollups, materialPurchasesMonthlyRollups, commissions, expenses, expensesHasMore }`
- `GET /auth/google` → `302` redirect to Google OAuth consent with PKCE `S256` + `HttpOnly` `warehouse_oauth_tx` cookie
- `GET /auth/google/callback` → verifies `state` + PKCE, checks `email_verified && ALLOWED_EMAILS`, creates D1 session, sets 1-year `warehouse_session` cookie, redirects `302` to `/`
- `POST /auth/logout` → deletes D1 session, clears `warehouse_session` (and legacy `argolla_session`) cookies, redirects `302` to `/login` (or `200 { ok: true }` for JSON `Accept`)

## Materials & Purchasing

- `GET /api/materials` → `200 { materials: Material[] }` (supports `?q=`, `?category=`, `?lowStock=true`)
- `POST /api/materials` → `201 Material`
  - Payload: `{ name, category, supplierName, supplierCode?, unit ("pcs" | "strand" | "cm" | "g"), stockQtyMillis, lowStockThresholdMillis?, currentUnitCostMicros, currency?, notes?, photo?, copyPhotoFromMaterialId? }`
- `PATCH /api/materials/:id` → `200 Material`
  - Payload: `{ name?, category?, supplierName?, supplierCode?, unit?, lowStockThresholdMillis?, currentUnitCostMicros?, notes?, photo? (upload or null to remove), archived? }`
- `DELETE /api/materials/:id` → `200 { deletedId, name }` (rejects with `400` if referenced by an active Design Recipe or an active Commission)
- `POST /api/materials/:id/replace-and-delete` → `200 { deletedId, deletedName, replacementMaterialId, replacementMaterialName, replacedDesignCount }` (atomically swaps active Design Recipe lines from `:id` to `replacementMaterialId`, merging overlapping lines by summing `qtyPerUnitMillis` and combining notes, then archives `:id` while keeping historical builds, sales, and purchase rollups intact; rejects `400` for self-replacement, archived target, active Commissions, same-unit `designQuantities` overrides, merged notes exceeding 500 characters, or missing/incomplete/non-positive `designQuantities` when units differ, and `404` when source or target is missing or source is already archived)
  - Payload: `{ replacementMaterialId, designQuantities?: Array<{ designId, qtyPerUnitMillis }> }`
- `POST /api/suppliers` → `201 { name, suppliers }`
- `GET /api/material-photos/:photoId` → `200` auth-gated image binary (`image/jpeg`, `image/png`, or `image/webp`)
- `POST /api/materials/:id/purchases` → `201 { material, priceHistoryEntry, movement }`
  - Payload: `{ quantityMillis, totalCostMicros, supplierName?, notes? }`
- `POST /api/materials/:id/adjustments` → `201 { material, movement }`
  - Payload: `{ deltaQtyMillis, notes }` (rejects resulting negative stock with `400`)
- `GET /api/materials/:id/history` → `200 { material, priceHistory, movements }`

## Designs & Recipes

- `GET /api/designs` → `200 { designs: DesignWithRecipe[] }`
- `POST /api/designs` → `201 DesignWithRecipe`
  - Payload: `{ name, sku?, category, wholesalePriceMicros?, retailPriceMicros, notes?, recipe?: RecipeLineInput[], photos?: DesignPhotoUpload[], copyPhotoIds?: string[] }`
- `PATCH /api/designs/:id` → `200 DesignWithRecipe`
  - Payload: `{ name?, sku?, category?, wholesalePriceMicros?, retailPriceMicros?, notes?, archived? }`
- `PUT /api/designs/:id/recipe` → `200 DesignWithRecipe`
  - Payload: `{ lines: Array<{ materialId, qtyPerUnitMillis, notes? }> }`

## Forecasting & Production Builds

- `GET /api/forecast` → `200 { forecasts, lowStockMaterials, recentBuilds }`
- `POST /api/forecast/plan` → `200 BatchPlanResult`
  - Payload: `{ targets: Array<{ designId, desiredQty }> }`
- `GET /api/builds` → `200 { builds }` (30 latest by default. Pass both `cursorBuiltAt` and `cursorId` for the next older page, ordered by descending timestamp and ID.)
- `POST /api/builds` → `201 BuildRecord` (deducts materials and increments `designs.finished_stock_qty`, or `409 InsufficientStockError` with `{ shortages }`)
  - Payload: `{ designId, quantityBuilt, notes? }`
- `POST /api/builds/:id/void` → `200 BuildRecord` (restores materials and decrements `designs.finished_stock_qty` by `finished_stock_added`, or `409 BuildAlreadyVoidedError` / `409 InsufficientFinishedStockError`)

## Finished Stock, Consignment, Commissions & Sales

- `GET /api/sales` → `200 { sales: SaleRecord[], hasMore: boolean }` (supports `?month=YYYY-MM` or `__3m__`, `?channel=direct|wholesale`, `?limit=`, `?cursorSoldAt=`, `?cursorId=` keyset pagination)
- `POST /api/sales` → `201 SaleRecord` (deducts `designs.finished_stock_qty` when `stockSource="studio"` or `designs.local_stock_qty` when `stockSource="local"`, snapshots `unitCostMicros` + `unitPriceMicros`, or `409 InsufficientFinishedStockError`)
  - Payload: `{ designId, quantitySold, channel ("direct" | "wholesale"), stockSource? ("studio" | "local"), clientName?, unitPriceMicros, notes? }`
- `POST /api/sales/:id/void` → `200 SaleRecord` (restores `designs.finished_stock_qty`, `designs.local_stock_qty`, or returns linked commission to `ready` idempotently, or `409 SaleAlreadyVoidedError`)
- `POST /api/designs/:id/finished-stock` → `200 { design: DesignWithRecipe, adjustment: FinishedStockAdjustment }` (or `409 InsufficientFinishedStockError`)
  - Payload: `{ deltaQty, notes? }`
- `POST /api/local-transfers` → `201 { transfers: LocalStockTransfer[] }` (atomically moves one or more designs between studio stock and local consignment `designs.local_stock_qty`, or `409 InsufficientFinishedStockError`)
  - Payload: `{ direction ("to_local" | "from_local"), items: Array<{ designId, quantity }>, notes? }`
- `GET /api/commissions` → `200 { commissions: CommissionRecord[] }` (supports `?includeClosed=true`)
- `POST /api/commissions` → `201 CommissionRecord` (creates a direct client commission from an existing catalog Design or a one-off `custom` piece with optional materials or manual cost)
  - Payload: `{ clientName, kind ("catalog" | "custom"), designId?, title?, quantity?, unitPriceMicros, manualCostMicros?, materials?: Array<{ materialId, qtyMillis }>, notes? }`
- `POST /api/commissions/:id/build` → `200 CommissionRecord` (atomically deducts recipe/custom materials, snapshots costs, and moves status `pending` → `ready`, or `400 ValidationError` / `409 InsufficientStockError` / `409 CommissionStateError`)
- `POST /api/commissions/:id/deliver` → `200 { commission: CommissionRecord, sale: SaleRecord }` (marks commission `delivered` and logs a `direct` sale with `stockSource="commission"`, or `409 CommissionStateError`)
  - Payload: `{ unitPriceMicros?, notes? }`
- `POST /api/commissions/:id/cancel` → `200 CommissionRecord` (cancels a `pending` or `ready` commission and idempotently restores deducted materials if already built, or `409 CommissionStateError`)
- `GET /api/expenses` → `200 { expenses: ShopExpense[], hasMore: boolean }` (supports `?month=YYYY-MM|__3m__`, `?limit=`, `?cursorIncurredAt=`, `?cursorId=`)
- `POST /api/expenses` → `201 ShopExpense`
  - Payload: `{ title, amountMicros, category? ("packaging" | "shipping" | "local_fee" | "other"), notes? }`
- `POST /api/expenses/:id/void` → `200 ShopExpense`
