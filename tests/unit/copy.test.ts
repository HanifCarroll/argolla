import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  COPY_AUTH,
  COPY_ERRORS,
  COPY_FALLBACKS,
  formatHttpStatusError,
  formatMaxLengthError,
  formatMergedNotesOverflowError,
  formatNonNegativeIntError,
  formatNotFoundError,
  formatPositiveIntError,
  formatRequiredFieldError,
  normalizeUserErrorMessage,
} from "../../src/copy/esAr.ts";

const BANNED_SENTINELS = /\b(?:TODO|TBD|FIXME)\b|Lorem ipsum|\[placeholder\]/iu;

const BANNED_TUTEO_LEAKS =
  /\b(?:tú|contigo|puedes|tienes|quieres|añade|inicia sesión|terminés)\b/iu;

const BANNED_LEGACY_STRINGS = [
  "Material not found",
  "Design not found",
  "Build was already voided",
  "Photo preparation runs in the browser",
  "Opening stock",
  "Void build of",
  "Missing material",
  "Session expired. Redirecting",
  "Request failed (",
  "Sign in required",
  "Google sign-in was cancelled",
  "Invalid OAuth state signature",
  "Malformed OAuth state payload",
  "Error de sesión",
  "Up to 8 photos",
  "Adjustment would make stock negative",
  "D1 binding DB is not available",
  "Esperá un segundo antes de guardar.",
  "Alguna foto pesa demasiado.",
  "Acortalas en el modelo antes de reemplazar el insumo.",
  "volvió a Lista.",
  "¡Listo! Descontamos",
  "Venta al local",
  "Total que pagué",
  "Ver también sin stock",
  "Esa pantalla no existe.",
  "en este celular",
  "Devuelto (Deshecho)",
  "Devuelto (Encargo cancelado)",
  "Valor est.",
  "Costo insumos est.",
  "Ganancia neta est.",
  "Cambiar tema oscuro",
  "Detalle opcional...",
] as const;

const collectTsFiles = (dir: string): ReadonlyArray<string> => {
  const out: Array<string> = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      out.push(...collectTsFiles(fullPath));
    } else if (fullPath.endsWith(".ts")) {
      out.push(fullPath);
    }
  }
  return out;
};

describe("es-AR copy catalog and fence", () => {
  it("keeps all copy constants non-empty, sentinel-free, and in Rioplatense voseo", () => {
    const entries: ReadonlyArray<readonly [string, string]> = [
      ...Object.entries(COPY_ERRORS),
      ...Object.entries(COPY_AUTH),
      ...Object.entries(COPY_FALLBACKS),
      ["formatNotFoundError.Material", formatNotFoundError("Material")],
      ["formatNotFoundError.Design", formatNotFoundError("Design")],
      ["formatNotFoundError.Build", formatNotFoundError("Build")],
      ["formatNotFoundError.Sale", formatNotFoundError("Sale")],
      ["formatNotFoundError.Commission", formatNotFoundError("Commission")],
      ["formatNotFoundError.Expense", formatNotFoundError("Expense")],
      ["formatNotFoundError.Photo", formatNotFoundError("DesignPhoto")],
      ["formatNotFoundError.default", formatNotFoundError("Other")],
      [
        "formatRequiredFieldError",
        formatRequiredFieldError("Nombre del insumo"),
      ],
      ["formatMaxLengthError", formatMaxLengthError("Notas", 500)],
      ["formatNonNegativeIntError", formatNonNegativeIntError("Stock inicial")],
      ["formatPositiveIntError", formatPositiveIntError("Cantidad por pieza")],
      [
        "formatMergedNotesOverflowError.named",
        formatMergedNotesOverflowError(500, "Collar Sol", "Perla"),
      ],
      [
        "formatMergedNotesOverflowError.generic",
        formatMergedNotesOverflowError(500),
      ],
      ["formatHttpStatusError.401", formatHttpStatusError(401)],
      ["formatHttpStatusError.403", formatHttpStatusError(403)],
      ["formatHttpStatusError.404", formatHttpStatusError(404)],
      ["formatHttpStatusError.500", formatHttpStatusError(500)],
      ["formatHttpStatusError.418", formatHttpStatusError(418)],
    ];

    for (const [key, value] of entries) {
      expect(value.trim().length, key).toBeGreaterThan(0);
      expect(value, key).not.toMatch(BANNED_SENTINELS);
      expect(value, key).not.toMatch(BANNED_TUTEO_LEAKS);
    }
  });

  it("normalizes technical transport and database errors to Spanish", () => {
    expect(normalizeUserErrorMessage("TypeError: Failed to fetch")).toBe(
      COPY_ERRORS.connectionFailed
    );
    expect(normalizeUserErrorMessage("Request failed (500)")).toBe(
      COPY_ERRORS.connectionFailed
    );
    expect(normalizeUserErrorMessage("D1 binding DB is not available")).toBe(
      COPY_ERRORS.connectionFailed
    );
    expect(
      normalizeUserErrorMessage("SQLITE_CONSTRAINT: CHECK constraint failed")
    ).toBe(COPY_ERRORS.connectionFailed);
    expect(
      normalizeUserErrorMessage(
        "Completá «Nombre del insumo» antes de guardar."
      )
    ).toBe("Completá «Nombre del insumo» antes de guardar.");
    expect(normalizeUserErrorMessage("   ", COPY_ERRORS.serverError)).toBe(
      COPY_ERRORS.serverError
    );
  });

  it("prevents eliminated English leaks and off-voice regressions in src/", () => {
    const targets = [
      path.resolve(process.cwd(), "src/App.ts"),
      path.resolve(process.cwd(), "src/domain/forecast.ts"),
      path.resolve(process.cwd(), "src/server/router.ts"),
      ...collectTsFiles(path.resolve(process.cwd(), "src/ui")),
      ...collectTsFiles(path.resolve(process.cwd(), "src/services")),
    ];

    for (const filePath of targets) {
      const source = readFileSync(filePath, "utf-8");
      const rel = path.relative(process.cwd(), filePath);
      for (const banned of BANNED_LEGACY_STRINGS) {
        expect(
          source,
          `${rel} contained banned string: ${banned}`
        ).not.toContain(banned);
      }
    }
  });
});
