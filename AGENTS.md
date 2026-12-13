# Argolla

Open-source handmade accessories inventory, costing, forecasting, and AI vision recipe estimator PWA (`Effect 4.2.1` + `@effect/ui` + `@effect/ui-kit` + Cloudflare Workers + D1 + Workers AI + Alchemy + Tear).

## Required reading before editing

- Product & domain specs: `docs/PRD.md`, `docs/GLOSSARY.md`, `docs/ARCHITECTURE.md`, `docs/API.md`
- Coding standards & traits: `~/projects/agent-home/docs/coding-standards.md`, `.agents/traits/*.md`
- Shared skills: `effect`, `tear`, `traits`, `cloudflare-workers`, `wizard`

## Repository rules

- **Zero PII / secrets in git:** Never commit personal emails, personal names outside standard MIT copyright, `.dev.vars`, or `.env`.
- **Canonical terminology:** Use **Material**, **Design**, **Recipe**, **Build**, **Purchase**, and **Vision Check** consistently (never "piece", "component", or "item").
- **Integer fixed-point arithmetic:** Store quantities as `qty_millis` (`1000 = 1.000`) and prices as `cost_micros` (`10000 = $1.0000`).
- **Commands (run on Pro, never VPS):**
  - `bun install --frozen-lockfile`
  - `bun run ci:fast`
  - `bun run ci:full`
  - `bun run ci`
