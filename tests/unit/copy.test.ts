import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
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

const BANNED_UPPERCASE_SENTINELS = /\b(?:TODO|TBD|FIXME)\b/u;
const BANNED_PLACEHOLDER_SENTINELS = /lorem ipsum|\[placeholder\]/iu;

const BANNED_TUTEO_LEAKS =
  /(?<!\p{L})(?:tú|contigo|puedes|tienes|quieres|necesitas|añade|inicia sesión|ingresa|elige|escribe|guarda|intenta|terminés)(?!\p{L})/iu;

const ENGLISH_LEAK_PATTERNS: ReadonlyArray<RegExp> = [
  /\bis required\b/iu,
  /\bnot found\b/iu,
  /\bmust be\b/iu,
  /\bcannot be negative\b/iu,
  /\balready voided\b/iu,
  /\bcross-(?:site|origin) mutation rejected\b/iu,
  /\bmissing material\b/iu,
  /\bopening stock\b/iu,
  /\bvoid build of\b/iu,
  /\bfailed to fetch\b/iu,
  /\bsession expired\b/iu,
  /\brequest failed\b/iu,
  /\bsign in required\b/iu,
  /\bgoogle sign-in\b/iu,
  /\binvalid (?:oauth|input)\b/iu,
  /\bmalformed oauth\b/iu,
  /\bsomething went wrong\b/iu,
  /\bplease try again\b/iu,
  /^unknown$/iu,
  /\btypeerror:/iu,
  /\bsyntaxerror:/iu,
  /\bd1 binding\b/iu,
  /\bsqlite_/iu,
  /\bd1_/iu,
  /\berror!/iu,
  /(?<!\p{L})la acción falló(?!\p{L})/iu,
];

const TERMINOLOGY_DRIFT_PATTERNS: ReadonlyArray<RegExp> = [
  /venta al local/iu,
  /stock listo/iu,
  /stock disponible/iu,
  /\ben stock(?!\s+bajo)\b/iu,
  /\brecetas?\b/iu,
];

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
  "Costo ins. est.",
  "Ganancia est.",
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

const extractStringLiterals = (
  sourceText: string,
  fileName: string
): ReadonlyArray<string> => {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
  const literals: Array<string> = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      // Skip module specifiers on import/export declarations
      const { parent } = node;
      if (
        (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
        parent.moduleSpecifier === node
      ) {
        return;
      }
      literals.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return literals;
};

const isUiOrCopyFile = (relPath: string): boolean => {
  const norm = relPath.replaceAll("\\", "/");
  return (
    norm === "src/App.ts" ||
    norm.startsWith("src/ui/") ||
    norm.startsWith("src/copy/") ||
    norm.startsWith("src/services/") ||
    norm.startsWith("src/server/") ||
    norm.startsWith("src/domain/")
  );
};

const findCopyViolations = (
  text: string,
  relPath: string
): ReadonlyArray<string> => {
  const violations: Array<string> = [];
  const norm = relPath.replaceAll("\\", "/");
  const trimmed = text.trim();
  if (trimmed.length === 0) return violations;

  // Skip regex/technical detector catalog entries inside src/copy/esAr.ts
  // (their rendered user-facing values are checked separately).
  for (const banned of BANNED_LEGACY_STRINGS) {
    if (text.includes(banned)) {
      violations.push(`${norm}: banned legacy string "${banned}"`);
    }
  }

  for (const pattern of ENGLISH_LEAK_PATTERNS) {
    if (
      pattern.test(text) &&
      !(norm === "src/server/router.ts" && trimmed === "Not Found")
    ) {
      violations.push(
        `${norm}: English leak matching ${pattern} in "${trimmed}"`
      );
    }
  }

  if (isUiOrCopyFile(norm)) {
    if (
      BANNED_UPPERCASE_SENTINELS.test(text) ||
      BANNED_PLACEHOLDER_SENTINELS.test(text)
    ) {
      violations.push(`${norm}: banned sentinel in "${trimmed}"`);
    }
    if (BANNED_TUTEO_LEAKS.test(text)) {
      violations.push(`${norm}: off-voice tuteo/typo in "${trimmed}"`);
    }
    for (const pattern of TERMINOLOGY_DRIFT_PATTERNS) {
      if (
        pattern.test(text) &&
        !(
          norm === "src/ui/ShoppingList.ts" &&
          trimmed.startsWith("¡Ya tenés todo en stock!")
        )
      ) {
        violations.push(
          `${norm}: terminology drift matching ${pattern} in "${trimmed}"`
        );
      }
    }
  }

  return violations;
};

describe("es-AR copy catalog and AST fence", () => {
  it("keeps all rendered copy catalog values non-empty, clean, and in Rioplatense voseo", () => {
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
      expect(findCopyViolations(value, `src/copy/esAr.ts#${key}`)).toEqual([]);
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
    expect(normalizeUserErrorMessage("Unexpected end of JSON input")).toBe(
      COPY_ERRORS.connectionFailed
    );
    expect(normalizeUserErrorMessage("signal timed out")).toBe(
      COPY_ERRORS.connectionFailed
    );
    expect(
      normalizeUserErrorMessage("The requested file could not be read.")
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

  it("scans all src/ TypeScript literals including security, domain, and copy modules", () => {
    const targets = [
      path.resolve(process.cwd(), "src/App.ts"),
      ...collectTsFiles(path.resolve(process.cwd(), "src/copy")),
      ...collectTsFiles(path.resolve(process.cwd(), "src/domain")),
      ...collectTsFiles(path.resolve(process.cwd(), "src/server")),
      ...collectTsFiles(path.resolve(process.cwd(), "src/services")),
      ...collectTsFiles(path.resolve(process.cwd(), "src/ui")),
    ];

    const violations: Array<string> = [];
    for (const filePath of targets) {
      const rel = path.relative(process.cwd(), filePath).replaceAll("\\", "/");
      const source = readFileSync(filePath, "utf-8");
      const literals = extractStringLiterals(source, rel);
      for (const literal of literals) {
        violations.push(...findCopyViolations(literal, rel));
      }
    }

    expect(violations).toEqual([]);
  });

  it("rejects injected English, tuteo, and terminology regressions", () => {
    const badSamples: ReadonlyArray<readonly [string, string]> = [
      ["src/ui/DashboardView.ts", "Cuando terminés"],
      ["src/ui/DashboardView.ts", "Puedes armar 3"],
      ["src/ui/LoginView.ts", "Solo tú podés verlo"],
      ["src/ui/StockView.ts", "3 en stock"],
      ["src/services/Db.ts", " is required"],
      ["src/services/ClaspServer.ts", " not found"],
      ["src/domain/types.ts", "Missing material"],
      ["src/server/security.ts", "Cross-origin mutation rejected"],
      ["src/copy/esAr.ts#forbidden", "Material not found"],
      ["src/domain/forecast.ts", "Unknown"],
      ["src/services/Db.ts", " must be 120 characters or fewer"],
      ["src/ui/MaterialsView.ts", "Elige un insumo"],
      ["src/ui/LoginView.ts", "Ingresa con Google"],
      ["src/ui/DesignsView.ts", "Editar receta"],
      ["src/ui/StockView.ts", "Elige una pieza o guarda los cambios."],
      ["src/ui/StockView.ts", "Something went wrong. Please try again."],
      ["src/ui/LoginView.ts", "TypeError: Cannot read properties of undefined"],
      ["src/ui/LoginView.ts", "D1 binding unavailable"],
      ["src/ui/LoginView.ts", "SQLITE_CONSTRAINT: expenses.id"],
      ["src/ui/DesignsView.ts", "Editar recetas"],
      ["src/ui/StockView.ts", "Error!"],
      ["src/ui/StockView.ts", "La acción falló"],
      ["src/ui/StockView.ts", "La acción falló."],
    ];

    for (const [relPath, sample] of badSamples) {
      expect(
        findCopyViolations(sample, relPath).length,
        `${relPath}: ${sample}`
      ).toBeGreaterThan(0);
    }

    // Confirm raw-material shopping list phrase stays allowed
    expect(
      findCopyViolations("¡Ya tenés todo en stock!", "src/ui/ShoppingList.ts")
    ).toEqual([]);
  });

  it("links VOICE.md from AGENTS.md, docs/GLOSSARY.md, and docs/PRD.md without English-only mandate", () => {
    const agents = readFileSync(
      path.resolve(process.cwd(), "AGENTS.md"),
      "utf-8"
    );
    const glossary = readFileSync(
      path.resolve(process.cwd(), "docs/GLOSSARY.md"),
      "utf-8"
    );
    const prd = readFileSync(
      path.resolve(process.cwd(), "docs/PRD.md"),
      "utf-8"
    );

    expect(agents).toContain("VOICE.md");
    expect(glossary).toContain("VOICE.md");
    expect(prd).toContain("VOICE.md");
    expect(prd).toContain("Argentine Spanish");
    expect(prd).not.toContain("Plain, jargon-free English");
  });
});
