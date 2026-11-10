import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildRepoIndex } from "../../src/code-index/file-graph/repo/index.ts";
import { buildFactsMaps } from "../../src/code-index/fact-graph/index.ts";
import { createJavascriptPack } from "../../src/code-index/lang/index.ts";
import { write } from "./support.ts";

for (const extension of ["js", "ts"]) {
  it(`links functions and JSX through foreign repository, MF and library barrels (${extension})`, () => {
    const host = fs.mkdtempSync(path.join(os.tmpdir(), "public-modules-"));

    const providers = [
      { name: "repo", alias: "nodejs", source: "nodejs/index" },
      { name: "remote", source: "core/component" },
      { name: "library", source: "@x/ui-kit" },
    ];

    const roots = providers.map((provider) => ({
      name: provider.name,
      path: path.join(host, provider.name),
      sourceRoot: "src",
      ...("alias" in provider ? { alias: provider.alias } : {}),
    }));

    const app = { name: "app", path: path.join(host, "app") };

    try {
      for (const root of roots) {
        write(
          root.path,
          `src/index.${extension}`,
          'export * from "./nested";',
        );

        write(
          root.path,
          `src/nested/index.${extension}`,
          'export { Component, foo } from "../impl";',
        );

        write(
          root.path,
          `src/impl.${extension}x`,
          "export const Component = () => null;\nexport function foo() { return 1; }",
        );
      }

      write(
        roots[1]!.path,
        "rspack.dev.js",
        'new ModuleFederationPlugin({ name: "core", exposes: { "./component": "./src/index" } });',
      );

      write(
        roots[2]!.path,
        "package.json",
        JSON.stringify({
          name: "@x/ui-kit",
          main: "./dist/index.js",
          types: "./dist/index.d.ts",
          exports: {
            ".": "./dist/index.js",
            "./component": `./src/index.${extension}`,
          },
        }),
      );

      write(
        roots[2]!.path,
        "dist/index.d.ts",
        "export declare const Component: () => null; export declare function foo(): number;",
      );

      write(
        app.path,
        "src/App.tsx",
        providers
          .map((provider, i) =>
            [
              `import { Component as C${i}, foo as f${i} } from "${provider.source}";`,
              `import * as N${i} from "${provider.source}";`,
              `f${i}(); C${i}(); const v${i} = <C${i} />; const n${i} = <N${i}.Component />;`,
            ].join("\n"),
          )
          .join("\n") +
          '\nimport * as Public from "@x/ui-kit/component"; const publicView = <Public.Component />;',
      );

      const index = buildRepoIndex([...roots, app], createJavascriptPack);
      const maps = buildFactsMaps(index.snapshots);

      const calls = maps.app!["src/App.tsx"]!.facts.filter(
        (fact) => fact.role === "call",
      );

      const appFile = index.snapshots.find(
        (snapshot) => snapshot.name === "app",
      )!.fileMap["src/App.tsx"]!;

      assert.equal(calls.length, 13);

      assert.deepEqual(calls.find((fact) => fact.object === "Public")?.origin, {
        file: `src/impl.${extension}x`,
        symbol: maps.library![`src/impl.${extension}x`]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "Component",
        )!.symbol,
        repo: "library",
      });

      for (const [i, provider] of providers.entries()) {
        assert.ok(
          appFile.out.some(
            (edge) =>
              edge.repo === provider.name &&
              edge.to === `src/index.${extension}`,
          ),
          provider.source,
        );

        for (const call of calls.filter(
          (fact) =>
            fact.name === `C${i}` ||
            fact.name === `f${i}` ||
            fact.object === `N${i}`,
        )) {
          const name = call.name === `f${i}` ? "foo" : "Component";
          const file = `src/impl.${extension}x`;

          const decl = maps[provider.name]![file]!.facts.find(
            (fact) => fact.role === "decl" && fact.name === name,
          )!;

          assert.ok(decl);

          assert.deepEqual(
            call.origin,
            { file, symbol: decl.symbol, repo: provider.name },
            `${provider.source}: ${call.name}:${call.line}`,
          );
        }
      }
    }

    finally {
      fs.rmSync(host, { recursive: true, force: true });
    }
  });
}
