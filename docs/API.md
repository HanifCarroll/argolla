# HTTP API Contract

All `/api/*` endpoints (except `GET /api/health`) require a valid `argolla_session` cookie (or explicit localhost `DEV_ALLOW_INSECURE=true`). Mutating endpoints (`POST`, `PUT`, `PATCH`, `DELETE`) enforce same-origin checks (`Sec-Fetch-Site` / `Origin` / `Referer`).

Quantities on the wire use integer `qtyMillis` (`1000 = 1.000` unit) and costs use integer `costMicros` (`10000 = $1.0000`) to guarantee zero floating-point drift end to end.

## System & Auth

- `GET /api/health` → `200 { ok, runtime, dbOk, visionProvider, authConfigured }`
- `GET /api/me` → `200 { email, displayName, expiresAt } | null`
- `GET /api/workspace` → `200 { user, materials, designs, customDesignTypes, suppliers, forecasts, lowStockMaterials, recentBuilds, benchmarkSummary, benchmarks }`
- `GET /auth/google` → `302` redirect to Google OAuth consent with PKCE `S256` + `HttpOnly` `clasp_oauth_tx` cookie
- `GET /auth/google/callback` → verifies `state` + PKCE, checks `email_verified && ALLOWED_EMAILS`, creates D1 session, sets 1-year `argolla_session` cookie, redirects `302` to `/`
- `POST /auth/logout` → deletes D1 session, clears `argolla_session` cookie, redirects `302` to `/login` (or `200 { ok: true }` for JSON `Accept`)

## Materials & Purchasing

- `GET /api/materials` → `200 { materials: Material[] }` (supports `?q=`, `?category=`, `?lowStock=true`)
- `POST /api/materials` → `201 Material`
  - Payload: `{ name, category, supplierName, supplierCode?, unit ("pcs" | "strand" | "cm" | "g"), stockQtyMillis, lowStockThresholdMillis?, currentUnitCostMicros, currency?, notes?, photo?, copyPhotoFromMaterialId? }`
- `PATCH /api/materials/:id` → `200 Material`
  - Payload: `{ name?, category?, supplierName?, supplierCode?, unit?, lowStockThresholdMillis?, currentUnitCostMicros?, notes?, photo? (upload or null to remove), archived? }`
- `DELETE /api/materials/:id` → `200 { deletedId, name }` (rejects with `400` if referenced by an active Design Recipe)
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
- `GET /api/builds` → `200 { builds }`
- `POST /api/builds` → `201 BuildRecord` (or `409 InsufficientStockError` with `{ shortages }`)
  - Payload: `{ designId, quantityBuilt, notes? }`
- `POST /api/builds/:id/void` → `200 BuildRecord` (or `409 BuildAlreadyVoidedError`)

## AI Vision Check & Accuracy Benchmark

- `POST /api/vision/estimate` → `200 VisionEstimateResult`
  - Payload: `{ imageBase64, mimeType, designId }`
- `GET /api/vision/benchmarks` → `200 { summary, benchmarks }`
- `POST /api/vision/benchmarks` → `201 VisionBenchmarkRecord`
  - Payload: `{ designId, designName, provider, model, notes?, lines: Array<{ materialId, materialName, unit, estimatedQtyMillis, actualQtyMillis, confidence, reasoning? }> }`
