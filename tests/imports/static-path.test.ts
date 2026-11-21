import { it } from "node:test";
import assert from "node:assert/strict";
import { buildFileGraph } from "../../src/code-index/file-graph/index.ts";
import {
  createJavascriptPack,
  parseModule,
} from "../../src/code-index/lang/index.ts";
import { withFixture } from "../../src/test/pipeline.ts";

for (const extension of ["js", "ts"]) {
  for (const loader of ["import", "require"]) {
    it(`extracts only the immediate first literal argument of ${loader} (${extension})`, () => {
      const literal = `./plugin.${extension}`;
      const decoy = `./decoy.${extension}`;

      const source = [
        `${loader}(/* before */ "${literal}" /* after */);`,
        `${loader}(resolvePath("${decoy}"));`,
        `${loader}(name, "${decoy}");`,
        `${loader}("${decoy}" + suffix);`,
        `${loader}(flag ? "${decoy}" : name);`,
        `${loader}(\`${decoy}\`);`,
        `${loader}();`,
      ].join("\n");

      const parsed = parseModule(source, `entry.${extension}`);

      assert.deepEqual(parsed.imports, [
        { source: literal, specifiers: ["*"], kind: "import", line: 1 },
      ]);

      withFixture(
        {
          [`entry.${extension}`]: source,
          [`plugin.${extension}`]: "export function run() {}",
          [`decoy.${extension}`]: "export function run() {}",
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

          assert.deepEqual(fileMap[`entry.${extension}`]!.out, [
            {
              to: `plugin.${extension}`,
              specifiers: ["*"],
              kind: "import",
              line: 1,
            },
          ]);

          assert.deepEqual(fileMap[`plugin.${extension}`]!.in, [
            {
              from: `entry.${extension}`,
              specifiers: ["*"],
              kind: "import",
              line: 1,
            },
          ]);

          assert.deepEqual(fileMap[`decoy.${extension}`]!.in, []);
        },
      );
    });
  }
}
