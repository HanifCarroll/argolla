import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    ".agents/traits/**",
    "migrations/**",
    "dist/**",
    "**/*.md",
    "**/*.sql",
    "**/*.jsonc",
  ],
});
