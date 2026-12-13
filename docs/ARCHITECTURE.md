# Architecture

Argolla is built on Effect 4 (`4.2.1`), `@effect/ui` / `@effect/ui-kit`, Tailwind CSS v4, `@effect/sql-d1`, and Alchemy (`@alchemy.run/cloudflare`) targeting a single pure-`fetch` Cloudflare Worker backed by D1 and Workers AI.

## 1. Layered Effect 4 Design

Every I/O boundary is modeled as an Effect `Context.Service` with explicit `.cloudflareLayer`, `.fromD1(...)`, and `.testLayer(...)` implementations:

- `AppConfig`: Environment & secret configuration (`SITE_ORIGIN`, Google OAuth credentials, `SESSION_SECRET`, `ALLOWED_EMAILS`, `VISION_PROVIDER`, `VISION_MODEL`, optional BYOK keys, `DEV_ALLOW_INSECURE`).
- `Db`: `@effect/sql-d1` (`D1Client.make({ db })` scoped per operation with `Reactivity.layer`), atomic `sql.batch` writes, parameterized queries, and tagged errors (`DbUnavailableError`, `DbQueryError`, `ValidationError`, `NotFoundError`, `InsufficientStockError`, `BuildAlreadyVoidedError`, `ConflictError`).
- `Auth`: Google OAuth 2.0 Authorization Code + PKCE (`S256`) flow, email allowlist check, CSPRNG session issuance, SHA-256 token hashing in D1 `sessions`, 1-year `HttpOnly` cookie, and 24-hour rolling renewal. Fails closed (`403`) whenever auth secrets are missing outside explicit localhost dev mode.
- `VisionEstimator`: Pluggable photo estimation service supporting Cloudflare Workers AI (`env.AI` with `@cf/meta/llama-3.2-11b-vision-instruct`), optional `gemini` / `openai` adapters, and a deterministic `mock` / `testLayer`.
- `ArgollaClient` / `ArgollaServerLayer`: `@effect/ui` `Command.Service` boundary decoupling UI actions from HTTP vs. direct server rendering.

## 2. Transactional & Data Invariants

1. **Integer fixed-point math:** Quantities are stored as `qty_millis` (`1000 = 1.000` unit) and money as `cost_micros` (`10000 = $1.0000`).
2. **Atomic Purchases (`POST /api/materials/:id/purchases`):** Single `D1Client.batch` updates `materials.stock_qty_millis` and `current_unit_cost_micros`, appends `material_price_history`, and inserts `stock_movements`.
3. **Atomic Builds (`POST /api/builds`):** Pre-validates non-empty Recipe and sufficient stock, then executes one `D1Client.batch` inserting `builds`, inserting `build_material_snapshots`, guarding each `UPDATE materials SET stock_qty_millis = stock_qty_millis - ? WHERE id = ? AND stock_qty_millis >= ?`, and inserting `stock_movements`. If a concurrent request raced stock down between pre-check and update, affected rows fail the post-check and trigger safe rollback/error handling.
4. **Idempotent Void Build (`POST /api/builds/:id/void`):** Checks `status = 'active'` and atomically updates `status = 'voided' WHERE id = ? AND status = 'active'`, restores exact snapshotted quantities, and logs `build_void` movements.
5. **No request-scoped caching across isolates:** No Effect `ManagedRuntime` or request-bound service instance is cached at module scope.

## 3. Auth & PWA Caching Boundary

- Unauthenticated requests to `/api/*` (except `/api/health`) return `401 Unauthorized` JSON.
- Unauthenticated browser requests to app pages (`/`, `/materials`, `/designs`, `/vision`) redirect `302` to `/login`.
- Public/exempt routes: `/login`, `/auth/google`, `/auth/google/callback`, `/auth/logout`, `/api/health`, `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest`, `/sw.js`, `/icons/*`, and built static `/assets/*`.
- `/sw.js` caches only static icons/manifest assets (`Cache-First` for `/icons/*` and `/manifest.webmanifest`, `Network-Only` for HTML pages and `/api/*`) so login redirects and stock reads are never served stale from a Service Worker cache.
