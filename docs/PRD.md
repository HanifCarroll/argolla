# Product Requirements Document (PRD): Warehouse

## 1. Purpose & Problem Statement

Building handmade accessories (necklaces, bracelets, earrings, charms) requires keeping track of dozens of small raw supplies—chains sold by the centimeter, clasps, jump rings, pearls, beads, and wire—often bought from specific suppliers under store-specific item codes.

Without a dedicated system:
- It is hard to know at a glance **how many units of a finished accessory can still be built** from current stock before taking an order or attending a market.
- Supplier prices shift over time, silently eroding margins unless unit costs update automatically when supplies are restocked.
- Once pieces are built, it is easy to lose track of how many finished accessories are currently ready to sell and how much has already been sold across direct and wholesale channels.

**Warehouse** solves this with a mobile-first, private PWA designed for a non-technical shop owner on Android (with full desktop support), combining exact raw-supply inventory, Recipe costing, finished-goods stock, and direct/wholesale sales tracking.

---

## 2. Target User & Platform

- **Primary user:** Non-technical handmade jewelry and accessories maker working on a workbench and buying supplies in stores or online.
- **Primary device:** Android phone (Chrome / installed Home Screen PWA) for quick workbench build logging, checking ready stock, logging sales, and restocking at the store.
- **Secondary device:** Desktop browser for bulk Recipe setup, price history audits, and reviewing finished stock and monthly sales summaries.
- **Language & tone:** Argentine Spanish (*Rioplatense*, *voseo*) governed by [VOICE.md](./VOICE.md) and aligned with the domain concepts in [GLOSSARY.md](./GLOSSARY.md).

---

## 3. Core Vocabulary (Canonical Terms)

See [GLOSSARY.md](./GLOSSARY.md): **Material**, **Design**, **Recipe**, **Build**, **Purchase**, **Finished Stock**, **Sale**. Ambiguous terms (`piece`, `component`, `item`) are intentionally excluded from the product UI and API.

---

## 4. Functional Requirements

### FR-1: Materials Catalog & Supplier Codes
- Each Material stores: `name`, `category` (`chain` | `pearl` | `bead` | `clasp` | `finding` | `wire` | `charm` | `packaging` | `other`), `supplierName`, `supplierCode`, `unit` (`pcs` | `cm` | `g`), `stockQty`, `lowStockThreshold`, `currentUnitCost`, and optional `notes`.
- **One preferred store per Material:** Each Material binds directly to the store where it is purchased and that store's exact item code (`supplierCode`). Search matches across both Material name and `supplierCode` (e.g., searching `CH-18G` immediately surfaces the chain).
- Stock can be adjusted manually (`adjustment` with reason) when doing a physical inventory count, strictly preventing negative balances.
- Deleting a Material that is unused archives it directly (`Sí, eliminar`). If active Designs still reference it, `Eliminar` guides the user to pick an existing replacement Material (asking for per-Design quantities when units differ, and merging quantities when a Design already uses the replacement) to atomically swap affected Recipes and archive the old Material without affecting historical Builds, Sales, or Purchase totals.

### FR-2: Automatic Cost Tracking & Price History
- Recording a **Purchase** (`quantity` + `totalCost`, or `quantity` + `unitCost`) atomically:
  1. Adds `quantity` to `stockQty`.
  2. Calculates the new unit cost (`totalCost / quantity`, supporting sub-cent precision to `$0.0001`).
  3. Updates `currentUnitCost` on the Material.
  4. Appends an immutable record to `material_price_history` showing previous unit cost, new unit cost, percentage change, quantity bought, total paid, and timestamp.
  5. Appends a `purchase` row to `stock_movements`.
- Design unit costs and gross margins recalculate dynamically from each Recipe Material's latest `currentUnitCost`.

### FR-3: Designs & Once-Per-Design Recipes
- A Design represents a finished accessory (`name`, `category`, optional `sku`, optional `retailPrice`, `notes`).
- The maker builds a sample once and records its **Recipe** (e.g., `42 pcs` Pearl + `38 cm` Box Chain + `1 pcs` Clasp + `2 pcs` Jump Ring).
- Adding a Material to a Recipe uses an inline searchable combobox that opens on tap and filters live (accent-insensitive) across Material name, supplier name, supplier code, unit, and notes.
- Recipes reject duplicate Materials and zero/negative quantities.
- Live Recipe editor previews the exact **Material Cost per Unit** and **Gross Margin** before saving.
- Creating a Design includes an inline editable Recipe builder (live searchable combobox, quantities, and live Material Cost per Unit preview) so makers can create a Design and add its Materials in one continuous flow; saving opens the new Design detail view directly (and opens the Recipe editor automatically when saved with no Materials yet).
- Designs can be duplicated inline (`Duplicar`), pre-filling metadata and editable Recipe lines while leaving photos blank so each variant gets its own photo.

### FR-4: Live Build-Capacity Forecasting & Batch Planner
- **Per-Design Forecast:** For every Design with a non-empty Recipe, Warehouse computes in real time:
  - `canBuild`: `min(floor(material.stockQty / line.quantityPerUnit))` across all Recipe lines.
  - **Bottleneck Material(s):** Which Material(s) limit `canBuild` right now (highlighting `0` buildable Designs or low-runway items).
  - **Unit Cost & Margin:** Sum of `line.quantityPerUnit * material.currentUnitCost` compared to `retailPrice`.
- **Multi-Design Batch Planner:** The user can enter desired quantities across multiple Designs (e.g., `5 × Perla Necklace` + `8 × Sol Bracelet`) when preparing for a market or restock trip. Warehouse aggregates shared Material demand across all selected Designs and outputs a **Supplier Shopping List** grouped by `supplierName` with `supplierCode`, `deficit`, and `estimatedRestockCost`.

### FR-5: One-Tap Build Deduction & Safe Undo
- Tapping **Log Build** (default `1` unit, or custom batch quantity `N`) atomically:
  1. Verifies sufficient stock for every Material in the Design's Recipe (returning structured shortages if any Material is short—never partially deducting).
  2. Deducts `N × quantityPerUnit` from each Material in a single atomic D1 batch.
  3. Snapshots the exact deducted quantities and unit costs into `build_material_snapshots`.
  4. Records `stock_movements` linked to the Build ID.
- **Undo (Void Build):** Any active Build can be voided from Recent Builds (`POST /api/builds/:id/void`). Voiding atomically restores the exact snapshotted quantities back to stock, records `build_void` movements, and is idempotent (double-tapping Void cannot restore stock twice).

### FR-6: Finished Stock & Sales (`Stock y ventas`)
- **Goal:** Track ready-to-sell finished inventory for every Design and record direct (`Venta directa`) and wholesale (`Venta a local`) sales with automatic revenue and estimated profit summaries.
- **Lifecycle:**
  1. Logging a **Build** (`Hice N`) deducts raw Materials and atomically increments that Design's `finishedStockQty` (`En taller`). Voiding a Build reverses both.
  2. **Manual adjustment (`+ Ajustar stock`):** Lets the maker add pre-existing finished pieces or correct counts (gifts, damage, physical count) without altering raw Materials, strictly preventing negative stock.
  3. **Recording a Sale (`Vender`):** Two-tap modal with quantity stepper, channel toggle (`Venta directa` pre-filling retail price vs. `Venta a local` pre-filling wholesale price), editable unit price, and optional client/fair note. Atomically deducts `finishedStockQty` and snapshots `unitCostMicros` and `unitPriceMicros`.
  4. **Accumulated Net Profit Hero Card:** Displays accumulated net profit (`Facturado − Insumos usados − Gastos extras`) with margin percentage, a cumulative SVG profit curve across the selected period (`Todo`, `Este mes`, `3 meses`, or specific month), net profit split by channel (`Venta directa` vs. `Venta a local`), and a cash-balance footer comparing revenue against raw supply purchases (`material_price_history`) and extra expenses (`+ Gasto`).
  5. **Local Consignment (`En el local`):** Tracks pieces left at the store (`designs.local_stock_qty`) separately from studio stock (`En taller`), supports multi-model batch transfers (`+ Llevar al local` / `Traer`), and lets the maker tap `Se vendió` when the store reports sold pieces.
  6. **Direct Commissions (`Encargos`):** Manages direct client commissions for both existing catalog models and one-off custom pieces (`A medida`, with optional raw material picker or manual cost, without deposits or due dates). One-tap `Armar` deducts raw materials, `Entregar y cobrar` logs a `Venta directa` sale into accumulated net profit, and `Cancelar encargo` (with inline confirmation) restores deducted materials.
  7. **Sales History & Extra Expenses (`Vendidas`):** Groups sales chronologically (`Hoy`, `Ayer`, date), filters by channel (`Todas` / `Directa` / `A local`) and period, supports idempotent `Anular` with inline confirmation (restoring studio stock, local stock, or returning a delivered commission to `Encargos` as `Lista`), and manages optional extra expenses (`+ Gasto`, with inline delete confirmation). Deleting a saved Design photo also uses inline confirmation.

### FR-7: Private Android-First PWA & Google Allowlist Authentication
- **Installable PWA:** Valid `/manifest.webmanifest`, app icons (`192x192`, `512x512`, maskable SVG), `theme-color`, and a lightweight `/sw.js` shell/icon service worker (explicitly avoiding caching authenticated HTML/API responses so stale auth state never occurs).
- **Authentication:**
  - Single `"Continue with Google"` button on `/login`.
  - OAuth 2.0 Authorization Code flow with PKCE (`S256`) and `HttpOnly` `state` validation.
  - Server checks `email_verified === true` AND `email.toLowerCase()` is in `ALLOWED_EMAILS`. Non-allowlisted Google accounts receive `403 Access Denied` with no session created.
  - **1-Year Rolling Session:** D1 `sessions` table stores SHA-256 hash of a 32-byte CSPRNG token (`warehouse_session` cookie: `HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`, `Secure` on HTTPS). Sessions older than 24h since `last_seen_at` automatically extend `expires_at` by another 365 days so regular use never forces re-login.
  - **Fail Closed:** If `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET`, or `ALLOWED_EMAILS` is missing, the server refuses access (`403`) unless `DEV_ALLOW_INSECURE=true` on explicit `localhost` / `127.0.0.1`.
  - **Private SEO posture:** `/robots.txt` returns `Disallow: /`, `/sitemap.xml` returns `404`, and `workers.dev` / preview URLs are disabled in production.
---

## 5. Non-Functional Requirements

- **Correctness first:** All multi-table mutations (`Purchase`, `Build`, `Void Build`, `Save Recipe`, `Sale`, `Void Sale`, `Adjust Finished Stock`) execute inside a single `D1Client.batch` (`sql.batch`). Concurrency races during Build deductions are prevented by `WHERE stock_qty_millis >= ?` guards and verified by `@anomaly/tear` concurrent model tests.
- **Zero floating-point drift:** All stock, Recipe quantities, and prices use integer fixed-point math (`qty_millis` and `cost_micros`) in persistence and domain calculations.
- **Audit-ready open source:** Zero hardcoded emails, personal names, secrets, or proprietary data in git. Clear documentation, reproducible checks (`bun run ci`), MIT license, and `SECURITY.md`.

---

## 6. Out of Scope (v1)

- Public storefront / checkout / customer orders.
- Accounting tax exports or multi-currency live FX feeds (single shop currency, default `USD`, stored per Material).

### Mobile navigation
Hacer opens with buildable Designs, falls back to shortages when none are available, and shows three recent Builds with access to all older Builds in pages. A row logs one Build directly or opens details for quantity, costs, margins, and required Materials. Insumos owns the shared batch planner. Low stock filters either category or supplier groups. Material details prioritize purchases and link to dependent Designs. Modelos keeps photo shelves and category grids, with links from each Recipe to the corresponding Material and explicit shortages. Older Builds load on demand. The initial workspace and mutation contracts stay unchanged.
