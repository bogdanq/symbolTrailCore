import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildRepoIndex } from "../../src/code-index/file-graph/repo/index.ts";
import { buildFactsMaps } from "../../src/code-index/fact-graph/index.ts";
import { createJavascriptPack } from "../../src/code-index/lang/index.ts";
import { parseCatalog } from "../../src/code-index/run/storage/index.ts";
import { toRootInputs } from "../../src/cli/args.ts";
import { write } from "./support.ts";

for (const extension of ["js", "ts"]) {
  it(`resolves catalog exposes without searching Rspack (${extension})`, () => {
    const host = fs.mkdtempSync(path.join(os.tmpdir(), "manual-exposes-"));
    const remote = path.join(host, "remote");
    const app = path.join(host, "app");
    const prefix = extension === "js" ? "core" : "remote";

    const exposes = {
      ".": "./src/index",
      component: "./src/index",
      "./view": "./src/index",
    };

    try {
      write(
        remote,
        `src/index.${extension}`,
        'export { foo } from "./impl";',
      );

      write(
        remote,
        `src/impl.${extension}`,
        "export function foo() { return 1; }",
      );

      // Чтение каталога как файла выбросит EISDIR, если поиск Rspack всё же запустится.
      fs.mkdirSync(path.join(remote, "rspack.dev.js"));

      write(
        app,
        `main.${extension}`,
        `import { foo as a } from "${prefix}"; import { foo as b } from "${prefix}/component"; import { foo as c } from "${prefix}/view"; a(); b(); c();`,
      );

      const catalog = parseCatalog({
        active: "app",
        db: [
          {
            root: "app",
            roots: [
              {
                path: remote,
                name: "remote",
                alias: extension === "js" ? "core" : undefined,
                exposes,
              },
              { path: app, name: "app" },
            ],
          },
        ],
      })!;

      const roots = toRootInputs(catalog.db[0]!.roots);
      const index = buildRepoIndex(roots, createJavascriptPack);
      const maps = buildFactsMaps(index.snapshots);

      const declaration = maps.remote![`src/impl.${extension}`]!.facts.find(
        (fact) => fact.role === "decl" && fact.name === "foo",
      )!;

      const calls = maps.app![`main.${extension}`]!.facts.filter(
        (fact) => fact.role === "call",
      );

      assert.equal(calls.length, 3);

      for (const call of calls) {
        assert.deepEqual(call.origin, {
          file: `src/impl.${extension}`,
          symbol: declaration.symbol,
          repo: "remote",
        });
      }

      const snapshot = index.snapshots.find((item) => item.name === "remote")!;

      assert.equal(snapshot.configuration?.exposes, JSON.stringify(exposes));

      assert.ok(
        !Object.keys(snapshot.configuration!).some((file) =>
          file.includes("rspack."),
        ),
      );

      assert.ok(
        index.snapshots[1]!.fileMap[`main.${extension}`]!.out.some(
          (edge) =>
            edge.repo === "remote" && edge.to === `src/index.${extension}`,
        ),
      );
    }

    finally {
      fs.rmSync(host, { recursive: true, force: true });
    }
  });
}

it("disables automatic exposes with an empty catalog map", () => {
  const host = fs.mkdtempSync(path.join(os.tmpdir(), "empty-exposes-"));

  const remote = {
    name: "remote",
    alias: "core",
    path: path.join(host, "remote"),
  };

  const app = { name: "app", path: path.join(host, "app") };

  try {
    write(
      remote.path,
      "src/index.ts",
      "export function foo() { return 1; }",
    );

    write(
      remote.path,
      "rspack.dev.js",
      'new ModuleFederationPlugin({ name: "core", exposes: { component: "./src/index" } });',
    );

    write(
      app.path,
      "main.ts",
      'import { foo } from "core/component"; foo();',
    );

    const automatic = buildRepoIndex([remote, app], createJavascriptPack);

    assert.ok(
      automatic.snapshots[1]!.fileMap["main.ts"]!.out.some(
        (edge) => edge.repo === "remote" && edge.to === "src/index.ts",
      ),
    );

    const manual = buildRepoIndex(
      [{ ...remote, exposes: {} }, app],
      createJavascriptPack,
    );

    const maps = buildFactsMaps(manual.snapshots);

    assert.ok(
      !manual.snapshots[1]!.fileMap["main.ts"]!.out.some(
        (edge) => edge.repo === "remote",
      ),
    );

    assert.equal(
      maps.app!["main.ts"]!.facts.find((fact) => fact.role === "call")?.origin,
      undefined,
    );
  }

  finally {
    fs.rmSync(host, { recursive: true, force: true });
  }
});
