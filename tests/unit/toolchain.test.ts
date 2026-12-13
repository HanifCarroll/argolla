import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const MISE_BUN_RE = /^bun\s*=\s*"(?<version>[^"]+)"/mu;
const MISE_NODE_RE = /^node\s*=\s*"(?<version>[^"]+)"/mu;
const PKG_BUN_RE = /^bun@(?<version>.+)$/u;
const CI_BUN_RE = /bun-version:\s*"(?<version>[^"]+)"/gu;
const CI_NODE_RE = /node-version:\s*"(?<version>[^"]+)"/gu;

describe("toolchain version parity", () => {
  it("keeps Bun and Node versions aligned across mise.toml, package.json, and CI", () => {
    const root = process.cwd();
    const mise = readFileSync(path.resolve(root, "mise.toml"), "utf-8");
    const pkg = JSON.parse(
      readFileSync(path.resolve(root, "package.json"), "utf-8")
    ) as { readonly packageManager?: string };
    const ci = readFileSync(
      path.resolve(root, ".github/workflows/ci.yml"),
      "utf-8"
    );

    const miseBun = MISE_BUN_RE.exec(mise)?.groups?.version;
    const miseNode = MISE_NODE_RE.exec(mise)?.groups?.version;
    const pkgBun = pkg.packageManager
      ? PKG_BUN_RE.exec(pkg.packageManager)?.groups?.version
      : undefined;
    const ciBuns = [...ci.matchAll(CI_BUN_RE)].map(
      (match) => match.groups?.version
    );
    const ciNodes = [...ci.matchAll(CI_NODE_RE)].map(
      (match) => match.groups?.version
    );

    expect(miseBun).toBeTruthy();
    expect(miseNode).toBeTruthy();
    expect(pkgBun).toBe(miseBun);
    expect(ciBuns.length).toBeGreaterThan(0);
    for (const ver of ciBuns) {
      expect(ver).toBe(miseBun);
    }
    expect(ciNodes.length).toBeGreaterThan(0);
    for (const ver of ciNodes) {
      expect(ver).toBe(miseNode);
    }
  });
});
