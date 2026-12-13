import { recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import vitest from "ultracite/oxlint/vitest";

export default defineConfig({
  env: core.env,
  extends: [core, vitest, recommended],
  ignorePatterns: [
    ...(core.ignorePatterns ?? []),
    "dist/**",
    "**/*.d.ts",
    "**/*.{js,jsx,mjs,cjs}",
  ],
  options: {
    typeAware: true,
  },
  rules: {
    "unicorn/throw-new-error": "off",
    "unicorn/filename-case": "off",
    "func-names": "off",
    "func-style": "off",
    curly: "off",
    "max-classes-per-file": "off",
    "no-redeclare": "off",
    eqeqeq: ["error", "smart"],
    "no-eq-null": "off",
    "import/consistent-type-specifier-style": "off",
    "typescript/array-type": "off",
    "typescript/strict-boolean-expressions": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "typescript/no-unnecessary-type-assertion": "off",
  },
  overrides: [
    {
      files: [
        "src/**/*.{ts,js}",
        "tests/**/*.{ts,js}",
        "scripts/**/*.{ts,js}",
        "alchemy.run.ts",
        "vite.config.ts",
        "vitest.config.ts",
      ],
      rules: {
        "effecttsgo/experimental-api-usage": "off",
        "effecttsgo/unstable-api-usage": "off",
      },
    },
    {
      files: ["**/*.{test,spec}.{ts,tsx,js,jsx}"],
      plugins: ["vitest"],
      rules: {
        "vitest/valid-expect": "off",
        "vitest/expect-expect": "off",
        "vitest/no-standalone-expect": "off",
        "vitest/require-top-level-describe": "off",
        "vitest/max-expects": "off",
        "vitest/prefer-strict-equal": "off",
        "vitest/prefer-expect-resolves": "off",
      },
    },
  ],
});
