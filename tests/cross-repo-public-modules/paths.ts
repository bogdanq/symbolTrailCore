import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildRepoIndex } from "../../src/code-index/file-graph/repo/index.ts";
import { buildFactsMaps } from "../../src/code-index/fact-graph/index.ts";
import { createJavascriptPack } from "../../src/code-index/lang/index.ts";
import { write } from "./support.ts";

it("respects consumer paths with an explicit alias and leaves missing JSX unresolved", () => {
  const host = fs.mkdtempSync(path.join(os.tmpdir(), "public-module-paths-"));

  const remote = {
    name: "remote",
    path: path.join(host, "remote"),
    alias: "core",
  };

  const app = { name: "app", path: path.join(host, "app") };

  try {
    write(
      remote.path,
      "src/index.ts",
      'export * from "./impl";',
    );

    write(
      remote.path,
      "src/impl.tsx",
      "export const Component = () => null;",
    );

    write(
      remote.path,
      "rspack.dev.js",
      'new ModuleFederationPlugin({ name: "core", exposes: { missing: "./src/absent" } });',
    );

    write(
      remote.path,
      "missing.tsx",
      "export const Missing = () => null;",
    );

    write(
      app.path,
      "tsconfig.json",
      JSON.stringify({
        compilerOptions: {
          jsx: "preserve",
          baseUrl: ".",
          paths: { "core/custom": ["../remote/src/index.ts"] },
        },
      }),
    );

    write(
      app.path,
      "App.tsx",
      'import { Component } from "core/custom"; import { Missing } from "core/missing"; function render(value: unknown) { return value; } const ok = <Component />; render(<Missing />);',
    );

    const index = buildRepoIndex([remote, app], createJavascriptPack);
    const maps = buildFactsMaps(index.snapshots);

    const calls = maps.app!["App.tsx"]!.facts.filter(
      (fact) => fact.role === "call",
    );

    assert.equal(
      calls.find((fact) => fact.name === "Component")?.origin?.repo,
      "remote",
    );

    assert.equal(
      calls.find((fact) => fact.name === "Missing")?.origin,
      undefined,
    );

    assert.ok(
      index.snapshots[1]!.fileMap["App.tsx"]!.out.some(
        (edge) => edge.repo === "remote" && edge.to === "src/index.ts",
      ),
    );
  }

  finally {
    fs.rmSync(host, { recursive: true, force: true });
  }
});
