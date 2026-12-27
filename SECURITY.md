# Security Policy

## Authentication & Access Control

Warehouse is a single-shop private web application protected by:

1. **Google OAuth 2.0 + PKCE (`S256`)** with a signed/HttpOnly CSRF `state` and PKCE transaction cookie (`warehouse_oauth_tx`).
2. **Strict Email Allowlist:** Only verified Google accounts (`email_verified === true`) matching an address in `ALLOWED_EMAILS` can create a session.
3. **Fail-Closed Defaults:** If `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET`, or `ALLOWED_EMAILS` is unset, all non-public routes return `403`. `DEV_ALLOW_INSECURE=true` is strictly restricted to `localhost` and `127.0.0.1`.
4. **Opaque Rolling Sessions:** Session tokens are 32-byte CSPRNG values whose SHA-256 hashes are stored in D1 (`sessions`), delivered via `HttpOnly; SameSite=Lax; Secure` cookies.
5. **Same-Origin CSRF Guard & Strict CSP:** All mutating HTTP endpoints verify `Sec-Fetch-Site` and `Origin`/`Referer`, and responses carry `Content-Security-Policy`, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff`.

## Reporting a Vulnerability

If you discover a security vulnerability, please avoid posting live exploits in public issues. Report it privately through GitHub Security Advisories for `HanifCarroll/warehouse`.
