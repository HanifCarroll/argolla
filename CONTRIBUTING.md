# Contributing to Argolla

Contributions are welcome. Before opening a pull request, please verify that your changes respect the domain vocabulary in `docs/GLOSSARY.md` and pass the full verification suite.

## Development Setup

Requirements (pinned in `mise.toml`):
- Bun `1.3.14`
- Node `24.18.0`

```bash
bun install --frozen-lockfile
```

### Local Development Mode

For local development without Google OAuth credentials, copy `.env.example` to `.dev.vars` (never commit `.dev.vars`) and set:

```env
DEV_ALLOW_INSECURE=true
VISION_PROVIDER=mock
```

Note: `DEV_ALLOW_INSECURE=true` only applies when requests arrive on `localhost` or `127.0.0.1` and fails closed on all other hosts.

## Verification Checks

Run the full check suite before submitting any PR:

```bash
bun run ci
```

This runs TypeScript (`tsc --noEmit`), `effect-tsgo oxlint --type-aware --deny-warnings`, `@effect/language-service` strict diagnostics, `oxfmt --check`, Vitest unit + Miniflare D1 integration tests, `@anomaly/tear` concurrent D1 model tests (`200` runs), and the production Vite SSR/client build.

## Privacy & Open-Source Hygiene

- Never commit `.env`, `.dev.vars`, OAuth credentials, database exports, or personal email addresses.
- Keep all test fixtures synthetic.
