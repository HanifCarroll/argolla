# Architecture

Warehouse is built on Effect 4 (`4.2.1`), `@effect/ui` / `@effect/ui-kit`, Tailwind CSS v4, `@effect/sql-d1`, and Alchemy (`@alchemy.run/cloudflare`) targeting a single pure-`fetch` Cloudflare Worker with Smart Placement (`placement: { mode: "smart" }`) backed by D1.

## 1. Layered Effect 4 Design

Every I/O boundary is modeled as an Effect `Context.Service` with explicit `.cloudflareLayer`, `.fromD1(...)`, and `.testLayer(...)` implementations:

- `AppConfig`: Environment & secret configuration (`SITE_ORIGIN`, Google OAuth credentials, `SESSION_SECRET`, `ALLOWED_EMAILS`, `DEV_ALLOW_INSECURE`).
- `Db`: `@effect/sql-d1` (`D1Client.make({ db })` scoped per operation with `Reactivity.layer`), single-round-trip `sql.batch` workspace reads (`getWorkspaceSnapshot`), atomic `sql.batch` writes, parameterized queries, and tagged errors (`DbUnavailableError`, `DbQueryError`, `ValidationError`, `NotFoundError`, `InsufficientStockError`, `InsufficientFinishedStockError`, `BuildAlreadyVoidedError`, `SaleAlreadyVoidedError`).
- `Auth`: Google OAuth 2.0 Authorization Code + PKCE (`S256`) flow, email allowlist check, CSPRNG session issuance, SHA-256 token hashing in D1 `sessions`, 1-year `HttpOnly` `warehouse_session` cookie (with legacy `argolla_session` upgrade), request-scoped `RequestSessionUser` reuse across middleware/API/SSR, and 24-hour rolling renewal. Fails closed (`403`) whenever auth secrets are missing outside explicit localhost dev mode.
- `ClaspClient` / `ClaspClientServerLayer`: `@effect/ui` `Query.Service` (`WorkspaceQuery`, fetched directly from D1 during SSR within the `1 second` server budget and invalidated automatically by mutating commands) and `Command.Service` boundary decoupling UI data loading and actions from HTTP vs. direct server rendering.

## 2. Transactional & Data Invariants

1. **Integer fixed-point math:** Quantities are stored as `qty_millis` (`1000 = 1.000` unit) and money as `cost_micros` (`10000 = $1.0000`). Finished-goods inventory (`finished_stock_qty`) and sales quantities are non-negative integers.
2. **Atomic Purchases (`POST /api/materials/:id/purchases`):** Single `D1Client.batch` updates `materials.stock_qty_millis` and `current_unit_cost_micros`, appends `material_price_history`, and inserts `stock_movements`.
3. **Atomic Builds (`POST /api/builds`):** Pre-validates non-empty Recipe and sufficient stock, then executes one `D1Client.batch` inserting `builds`, incrementing `designs.finished_stock_qty`, inserting `build_material_snapshots`, deducting each `materials.stock_qty_millis` (guarded by `CHECK(stock_qty_millis >= 0)`), and inserting `stock_movements`.
4. **Idempotent Void Build (`POST /api/builds/:id/void`):** Atomically marks `builds.status = 'voided' WHERE id = ? AND status = 'active'`, decrements `designs.finished_stock_qty` by `builds.finished_stock_added` (leaving legacy pre-migration builds with `0` untouched, and rejecting with `409` if built pieces are no longer in stock), restores exact snapshotted material quantities, and logs `build_void` movements (enforced once via unique partial index).
5. **Atomic Sales & Idempotent Void Sale (`POST /api/sales`, `POST /api/sales/:id/void`):** Recording a sale atomically decrements `designs.finished_stock_qty` (guarded by `CHECK(finished_stock_qty >= 0)`) and inserts a `design_sales` row with snapshotted `unit_cost_micros` and `unit_price_micros`. Voiding a sale atomically marks `status = 'voided'`, restores `designs.finished_stock_qty`, and inserts a `sale_void` row in `finished_stock_adjustments` (enforced once via unique partial index).
6. **Manual Finished Stock Adjustments (`POST /api/designs/:id/finished-stock`):** Atomically updates `designs.finished_stock_qty` (rejecting negative balances) and logs an entry in `finished_stock_adjustments` without touching raw materials.
7. **Local Consignment Transfers (`POST /api/local-transfers`):** Atomically moves batches between `designs.finished_stock_qty` and `designs.local_stock_qty` (`CHECK >= 0`) and records `local_stock_transfers` audit rows. Local consignment sales (`stockSource="local"`) deduct from `local_stock_qty` and restore it idempotently on `voidSale`.
8. **Direct Commissions & Extra Expenses (`commissions`, `commission_materials`, `shop_expenses`):** Building a commission atomically deducts raw materials (`stock_movements.kind = 'commission_build'`) and snapshots costs; delivering logs a `direct` sale (`stock_source = 'commission'`); cancelling a built commission restores exact snapshotted materials idempotently (`idx_stock_movements_commission_cancel_once`). Daily profit series, extra expenses, and raw supply purchase rollups are aggregated in SQL (Argentina UTC-3) for the Hero Net Profit Card.
7. **No request-scoped caching across isolates:** No Effect `ManagedRuntime` or request-bound service instance is cached at module scope.

## 3. Auth & PWA Caching Boundary

- Unauthenticated requests to `/api/*` (except `/api/health`) return `401 Unauthorized` JSON.
- Unauthenticated browser requests to app pages (`/`, `/stock`, `/materials`, `/designs`) redirect `302` to `/login`.
- Public/exempt routes: `/login`, `/auth/google`, `/auth/google/callback`, `/auth/logout`, `/api/health`, `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest`, `/sw.js`, `/icons/*`, and built static `/assets/*`.
- `/sw.js` caches only static icons/manifest assets (`Cache-First` for `/icons/*` and `/manifest.webmanifest`, `Network-Only` for HTML pages and `/api/*`) so login redirects and stock reads are never served stale from a Service Worker cache.
