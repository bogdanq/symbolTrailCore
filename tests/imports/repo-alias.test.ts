import assert from "node:assert/strict";
import { it } from "node:test";
import { toRootInputs } from "../../src/cli/args.ts";
import { buildFactsMaps } from "../../src/code-index/fact-graph/index.ts";
import { buildRepoIndex } from "../../src/code-index/file-graph/repo/index.ts";
import { createJavascriptPack } from "../../src/code-index/lang/index.ts";
import {
  parseCatalog,
  writeWorld,
} from "../../src/code-index/run/storage/index.ts";
import { withRepoFixtures } from "../../src/test/pipeline.ts";

for (const extension of ["js", "ts"]) {
  it(`resolves its own alias with a single configured repository (${extension})`, () => {
    withRepoFixtures(
      {
        library: {
          [`impl.${extension}`]:
            "export function make() { const finish = () => {}; return { finish }; }",
          [`index.${extension}`]:
            'import { make } from "@app/tools/impl";\nmake().finish();',
        },
      },
      (directories) => {
        const index = buildRepoIndex(
          [
            {
              name: "backend",
              path: directories.library!,
              alias: "@app/tools",
            },
          ],
          createJavascriptPack,
        );

        const maps = buildFactsMaps(index.snapshots);

        for (const name of ["make", "finish"]) {
          const declaration = maps.backend?.[`impl.${extension}`]?.facts.find(
            (fact) => fact.role === "decl" && fact.name === name,
          );

          const call = maps.backend?.[`index.${extension}`]?.facts.find(
            (fact) => fact.role === "call" && fact.name === name,
          );

          assert.ok(declaration);

          assert.deepEqual(call?.origin, {
            file: `impl.${extension}`,
            symbol: declaration.symbol,
          });
        }
      },
    );
  });

  it(`prefers the explicit alias over another repository's detected name (${extension})`, () => {
    withRepoFixtures(
      {
        library: {
          "package.json": '{"name":"@detected/tools"}',
          [`impl.${extension}`]:
            "export function make() { const finish = () => {}; return { finish }; }",
        },
        shadow: {
          "package.json": '{"name":"@app/tools"}',
          [`impl.${extension}`]:
            "export function make() { return { finish() {} }; }",
          [`missing.${extension}`]:
            "export function missingFactory() { return { missingMethod() {} }; }",
        },
        app: {
          [`index.${extension}`]: [
            'import { make } from "@app/tools/impl";',
            'import { missingFactory } from "@app/tools/missing";',
            "make().finish();",
            "missingFactory().missingMethod();",
          ].join("\n"),
        },
      },
      (directories) => {
        const index = buildRepoIndex(
          [
            { name: "shadow", path: directories.shadow! },
            {
              name: "backend",
              path: directories.library!,
              alias: "@app/tools",
            },
            { name: "app", path: directories.app! },
          ],
          createJavascriptPack,
        );

        assert.deepEqual(
          index.snapshots[2]?.fileMap[`index.${extension}`]?.out.map(
            (edge) => ({ repo: edge.repo, to: edge.to }),
          ),
          [{ repo: "backend", to: `impl.${extension}` }],
        );

        const maps = buildFactsMaps(index.snapshots);

        const calls = maps.app?.[`index.${extension}`]?.facts.filter(
          (fact) => fact.role === "call",
        );

        for (const name of ["make", "finish"]) {
          assert.equal(
            calls?.find((fact) => fact.name === name)?.origin?.repo,
            "backend",
          );
        }

        for (const name of ["missingFactory", "missingMethod"]) {
          const call = calls?.find((fact) => fact.name === name);

          assert.ok(call);
          assert.equal(call.origin, undefined);
        }
      },
    );
  });

  for (const alias of [undefined, "@app/tools"]) {
    it(`uses the configured repository alias or detects the package name (${extension}, alias=${alias})`, () => {
      const source = alias ?? "@detected/tools";

      withRepoFixtures(
        {
          library: {
            "package.json": '{"name":"@detected/tools"}',
            [`index.${extension}`]:
              "export function make() { const finish = () => {}; return { finish }; }",
          },
          app: {
            [`index.${extension}`]: `import { make } from "${source}";\nmake().finish();`,
          },
        },
        (directories) => {
          const roots = [
            {
              name: "backend",
              path: directories.library!,
              ...(alias ? { alias } : {}),
            },
            { name: "app", path: directories.app! },
          ];

          const catalog = parseCatalog({
            active: "app",
            db: [{ root: "app", roots }],
          });

          assert.ok(catalog);
          assert.deepEqual(catalog.db[0]?.roots, roots);

          const inputs = toRootInputs(catalog.db[0]!.roots);

          assert.deepEqual(inputs, roots);

          const index = buildRepoIndex(inputs, createJavascriptPack);

          assert.equal(index.snapshots[0]?.pkg, source);

          const edge =
            index.snapshots[1]?.fileMap[`index.${extension}`]?.out[0];

          assert.equal(edge?.repo, "backend");
          assert.equal(edge?.to, `index.${extension}`);

          const maps = buildFactsMaps(index.snapshots);

          for (const name of ["make", "finish"]) {
            const declaration = maps.backend?.[
              `index.${extension}`
            ]?.facts.find((fact) => fact.role === "decl" && fact.name === name);

            const call = maps.app?.[`index.${extension}`]?.facts.find(
              (fact) => fact.role === "call" && fact.name === name,
            );

            assert.ok(declaration);

            assert.deepEqual(call?.origin, {
              file: `index.${extension}`,
              repo: "backend",
              symbol: declaration.symbol,
            });
          }

          const stored = writeWorld(catalog, { root: "app", roots: inputs });

          assert.deepEqual(stored.db[0]?.roots, roots);
        },
      );
    });
  }
}

it("keeps the configured alias when publishing roots selected by path", () => {
  const previous = {
    active: "app",
    db: [
      {
        root: "app",
        roots: [{ name: "app", path: "/repos/app", alias: "@app/ui" }],
      },
    ],
  };

  const next = writeWorld(previous, {
    root: "app",
    roots: [{ name: "app", path: "/repos/app" }],
  });

  assert.deepEqual(next, previous);
});
