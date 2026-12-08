/** Разрешение адреса реэкспорта опирается на сохранённый индекс и одинаково в картах/SQL. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../../../../code-index/file-graph";
import { buildFactsMap } from "../../../../code-index/fact-graph";
import { createJavascriptPack } from "../../../../code-index/lang";
import {
  openIndex,
  readFileSkeleton,
  readRepo,
  writeRepo,
} from "../../../../sqlite/store";
import { graphFromMaps } from "../../../load";
import { runCardTool } from "../../../dispatch";
import { withFiles } from "../fixture";
import { mapsOf, sqlIndex } from "./sql-fixture";

it("does not attach a legacy multiline arrow export to another declaration on its binding line", () =>
  withFiles(
    {
      "a.js": "export function foo() {} export const bar =\n  () => {};\n",
      "barrel.js": 'export { bar as renamed } from "./a.js";\n',
    },
    async (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      for (const node of Object.values(fileMap)) {
        for (const target of Object.values(node.exports)) delete target.offset;
      }

      const graph = graphFromMaps(
        fileMap,
        buildFactsMap(fileMap),
        { root },
      );

      for (const symbol of ["foo", "bar"]) {
        const text = await runCardTool(
          graph,
          "context",
          { queries: [{ file: "a.js", symbol }] },
        );

        assert.match(text, /^incoming 0 files=\d+$/m);
        assert.match(text, /reexports unresolved/);
        assert.doesNotMatch(text, /reexport .*barrel\.js · \d/);
      }
    },
  ));

for (const extension of ["js", "ts"]) {
  for (const [kind, code] of [
    ["declarations", "export function foo() {} export function bar() {}\n"],
    [
      "arrow values",
      "export const foo = () => {}; export const bar =\n  () => {};\n",
    ],
  ]) {
    it(`returns only the correct declaration through aliases after SQLite reload (${extension}, ${kind})`, () => {
      const leaf = `a.${extension}`;

      const files = {
        [leaf]: code!,
        [`one.${extension}`]: `export { bar as renamed } from "./${leaf}";\n`,
        [`two.${extension}`]: `export { renamed as again } from "./one.${extension}";\n`,
        [`other.${extension}`]: `export { foo as renamed } from "./${leaf}";\n`,
        [`use.${extension}`]: `import { again } from "./two.${extension}"; again();\n`,
      };

      return withFiles(files, async (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap);

        const graph = graphFromMaps(
          fileMap,
          factsMap,
          { root },
        );

        const database = path.join(root, "index.sqlite");
        const writer = openIndex(database);

        writeRepo(
          writer,
          "app",
          mapsOf(graph),
          { root, at: "one" },
        );

        writer.close();
        const reader = openIndex(database);

        try {
          const index = sqlIndex(reader, root);
          graph.meta.version = index.meta.version;
          assert.deepEqual(readFileSkeleton(reader, "app"), fileMap);
          assert.deepEqual(readRepo(reader, "app")!.fileMap, fileMap);

          // Текущий текст не должен незаметно подменять сохранённые отношения.
          fs.writeFileSync(
            path.join(root, leaf),
            "// исходник изменён после публикации\n",
          );

          for (const symbol of ["foo", "bar"]) {
            const args = { queries: [{ file: leaf, symbol }] };

            const text = await runCardTool(
              graph,
              "context",
              args,
            );

            assert.equal(
              text,
              await runCardTool(
                index,
                "context",
                args,
              ),
            );

            assert.doesNotMatch(text, /reexports unresolved/);

            if (symbol === "bar") {
              assert.match(text, /one\.[jt]s:1:\d+ reexport renamed/);
              assert.match(text, /two\.[jt]s:1:\d+ reexport again/);
              assert.doesNotMatch(text, /other\.[jt]s:1:\d+ reexport/);

              assert.match(
                text,
                /1:\d+ call again · binding again use\.[jt]s:1:/,
              );

              const aliasArgs = {
                queries: [{ file: `two.${extension}`, symbol: "again" }],
              };

              const alias = await runCardTool(
                graph,
                "context",
                aliasArgs,
              );

              assert.equal(alias, text);

              assert.equal(
                alias,
                await runCardTool(
                  index,
                  "context",
                  aliasArgs,
                ),
              );
            }

            else {
              assert.match(
                text,
                /other\.[jt]s:1(?::\d+|@\d+)? reexport renamed/,
              );

              assert.doesNotMatch(
                text,
                /(?:one|two)\.[jt]s:1(?::\d+|@\d+)? reexport/,
              );

              assert.doesNotMatch(text, /use\.[jt]s:1(?::\d+|@\d+)? call /);
            }
          }
        }

        finally {
          reader.close();
        }
      });
    });
  }
}
