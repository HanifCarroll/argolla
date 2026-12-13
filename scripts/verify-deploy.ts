import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { AppRecipe } from "../src/config/recipe.ts";

const loadRecipe = (): AppRecipe | null => {
  const recipePath = path.resolve(process.cwd(), "app.recipe.json");
  if (!existsSync(recipePath)) return null;
  return JSON.parse(readFileSync(recipePath, "utf-8")) as AppRecipe;
};

const main = async (): Promise<void> => {
  const argUrl = process.argv.at(2);
  const recipe = loadRecipe();
  const baseUrl = (argUrl ?? recipe?.origin ?? "").replaceAll(/\/+$/gu, "");
  if (!baseUrl) {
    throw new Error("Usage: bun run verify:deploy -- <https://origin>");
  }

  const rootRes = await fetch(`${baseUrl}/`, { redirect: "manual" });
  const location = rootRes.headers.get("location") ?? "";
  const isLoginRedirect =
    rootRes.status >= 300 &&
    rootRes.status < 400 &&
    location.endsWith("/login");
  if (!isLoginRedirect && rootRes.status !== 403) {
    throw new Error(
      `Private app expected /login redirect or 403 on /, got ${rootRes.status} (${location})`
    );
  }

  const loginRes = await fetch(`${baseUrl}/login`, { redirect: "manual" });
  if (loginRes.status !== 200) {
    throw new Error(`Expected 200 on ${baseUrl}/login, got ${loginRes.status}`);
  }

  const healthRes = await fetch(`${baseUrl}/api/health`);
  if (healthRes.status !== 200) {
    throw new Error(`Expected 200 on /api/health, got ${healthRes.status}`);
  }
  const health = (await healthRes.json()) as {
    readonly ok?: boolean;
    readonly dbOk?: boolean;
    readonly authConfigured?: boolean;
  };
  if (!health.ok || !health.dbOk || !health.authConfigured) {
    throw new Error(`Unhealthy /api/health payload: ${JSON.stringify(health)}`);
  }

  const [robotsRes, sitemapRes, manifestRes] = await Promise.all([
    fetch(`${baseUrl}/robots.txt`),
    fetch(`${baseUrl}/sitemap.xml`),
    fetch(`${baseUrl}/manifest.webmanifest`),
  ]);
  if (robotsRes.status !== 200) {
    throw new Error(`Expected 200 on /robots.txt, got ${robotsRes.status}`);
  }
  const robotsBody = await robotsRes.text();
  if (!robotsBody.includes("Disallow: /")) {
    throw new Error("Private app /robots.txt must disallow indexing");
  }
  if (sitemapRes.status !== 404) {
    throw new Error(`Expected 404 on /sitemap.xml, got ${sitemapRes.status}`);
  }
  if (manifestRes.status !== 200) {
    throw new Error(
      `Expected 200 on /manifest.webmanifest, got ${manifestRes.status}`
    );
  }

  console.log(`PASS deploy verification for ${baseUrl}`);
};

await main();
