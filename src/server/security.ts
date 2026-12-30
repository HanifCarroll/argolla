import { COPY_ERRORS } from "../copy/esAr.ts";

export const EFFECT_UI_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy": EFFECT_UI_CSP,
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
};

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function safeOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function verifySameOriginRequest(request: Request): Response | null {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) return null;

  const url = new URL(request.url);
  const secFetchSite = request.headers
    .get("sec-fetch-site")
    ?.trim()
    .toLowerCase();
  if (secFetchSite === "cross-site") {
    return Response.json(
      { error: COPY_ERRORS.csrfRejected },
      { status: 403, headers: { "cache-control": "no-store" } }
    );
  }

  const originHeader = request.headers.get("origin")?.trim();
  const refererHeader = request.headers.get("referer")?.trim();
  const candidate =
    originHeader ?? (refererHeader ? safeOrigin(refererHeader) : null);

  if (candidate && (candidate === "null" || candidate !== url.origin)) {
    return Response.json(
      { error: COPY_ERRORS.csrfRejected },
      { status: 403, headers: { "cache-control": "no-store" } }
    );
  }
  return null;
}
