import { DevToolsVite } from "@effect/ui-devtools/node";
import { plugin as htmlServer } from "@effect/ui/html/HtmlServerVite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

const isAlchemyCloudflare =
  process.env.ALCHEMY_CLOUDFLARE_VITE_INJECTED === "1";

const VIRTUAL_WORKER_ID = "virtual:warehouse/effect-ui-worker";
const RESOLVED_VIRTUAL_WORKER_ID = `\0${VIRTUAL_WORKER_ID}`;

const alchemyEffectUiWorkerFix = (): Plugin => ({
  name: "warehouse:alchemy-effect-ui-worker-fix",
  config(config) {
    const input = config.environments?.ssr?.build?.rolldownOptions?.input;
    if (
      typeof input === "object" &&
      input !== null &&
      !Array.isArray(input) &&
      "index" in input &&
      input.index === "virtual:@effect/ui/server"
    ) {
      Object.assign(input, { index: VIRTUAL_WORKER_ID });
      return {
        build: { outDir: "dist" },
        environments: { client: { build: { outDir: "dist/client" } } },
      };
    }
    return {};
  },
  resolveId: (id) =>
    id === VIRTUAL_WORKER_ID ? RESOLVED_VIRTUAL_WORKER_ID : null,
  load: (id) =>
    id === RESOLVED_VIRTUAL_WORKER_ID
      ? [
          'import { handler } from "virtual:@effect/ui/server";',
          'export * from "virtual:@effect/ui/server";',
          "export default {",
          "  async fetch(request, env) {",
          "    const response = await handler(request);",
          "    if (response.status === 404 && env?.ASSETS) {",
          "      return env.ASSETS.fetch(request);",
          "    }",
          "    return response;",
          "  },",
          "};",
        ].join("\n")
      : null,
});

export default defineConfig(({ command }) => ({
  ...(isAlchemyCloudflare ? {} : { build: { outDir: "dist/client" } }),
  environments: {
    ssr: {
      resolve: {
        external: ["cloudflare:workers"],
      },
      build: {
        rolldownOptions: {
          external: [/^cloudflare:/u],
        },
      },
    },
  },
  plugins: [
    tailwindcss(),
    htmlServer({
      entry: "/src/server/entry.server.ts",
      serverOutDir: "dist/server",
    }),
    ...(isAlchemyCloudflare ? [alchemyEffectUiWorkerFix()] : []),
    ...(command === "serve" ? [DevToolsVite.plugin({ dispatch: true })] : []),
  ],
}));
