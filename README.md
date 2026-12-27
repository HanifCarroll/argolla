# Warehouse (`argolla`)

**Warehouse** is an open-source, mobile-first PWA for handmade accessories inventory, automatic material cost tracking, once-per-design Recipes, live build-capacity forecasting, finished-goods stock tracking, and sales history.

Built with **Effect 4**, **@effect/ui**, **@effect/ui-kit**, **Tailwind CSS v4**, **Cloudflare Workers**, **D1**, and **Alchemy**.

## Key Capabilities

- **Canonical Shop Vocabulary:** Clear separation between **Materials** (raw supplies with preferred store & item code), **Designs** (finished accessories), **Recipes** (Materials per 1 unit), **Builds** (atomic stock deductions that add to finished stock, with Undo), **Finished Stock** (ready-to-sell pieces), **Sales** (direct and wholesale sales with automatic profit calculation and Undo), and **Purchases** (restocks with automatic price history).
- **Automatic Unit Costing & Price History:** Logging a Purchase recalculates unit cost (to `$0.0001` precision), appends a price history entry, and updates every Design's live unit cost and gross margin.
- **Live Forecasting & Batch Planner:** Shows how many units of each Design you can build right now, identifies bottleneck Materials, and builds a store-grouped shopping list across multi-Design production batches.
- **Finished Stock & Sales (`Stock y ventas`):** Track ready-to-sell inventory per Design, adjust starting or physical counts without touching raw supplies, log direct (`Venta directa`) or wholesale (`Venta a local`) sales in two taps, and review revenue, estimated profit, and channel split by month.
- **Android-First Private PWA:** Installable Home Screen app secured by Google OAuth 2.0 + PKCE, an explicit `ALLOWED_EMAILS` allowlist, and a 1-year rolling `HttpOnly` session cookie.

## Documentation

- [Product Requirements Document (PRD)](./docs/PRD.md)
- [Domain Glossary](./docs/GLOSSARY.md)
- [Architecture](./docs/ARCHITECTURE.md)
- [API Contract](./docs/API.md)
- [Design System](./docs/DESIGN_SYSTEM.md)
- [Contributing](./CONTRIBUTING.md)
- [Security Policy](./SECURITY.md)

## Quick Start

```bash
bun install --frozen-lockfile
bun run ci
```

Run the interactive setup wizard to configure Google OAuth, `ALLOWED_EMAILS`, and Cloudflare deployment secrets:

```bash
./scripts/setup-wizard.sh
```

## License

[MIT](./LICENSE)
