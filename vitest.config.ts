import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      name: "cloudflare-workers-test-stub",
      resolveId: (id) => {
        if (id === "cloudflare:workers") return "\0cloudflare:workers";
        return null;
      },
      load: (id) => {
        if (id === "\0cloudflare:workers") return "export const env = {};";
        return null;
      },
    },
  ],
  test: {
    include: ["tests/unit/**/*.test.ts"],
  },
});
