import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap } from "../../../../code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../../code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../../code-index/lang/index.ts";
import {
  openIndex,
  readFileSkeleton,
  writeRepo,
} from "../../../../sqlite/store.ts";
import { contextCard } from "./index.ts";
import { graphFromMaps } from "../../../load.ts";
import type { GraphData } from "../../../types.ts";
import { withFiles } from "../fixture.ts";

function withIndexedFiles(
  files: Record<string, string>,
  run: (maps: GraphData, sql: GraphData) => Promise<void>,
) {
  return withFiles(files, async (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);

    const maps = graphFromMaps(
      fileMap,
      factsMap,
      { root },
      { repo: "app" },
    );

    const db = openIndex(":memory:");

    try {
      writeRepo(
        db,
        "app",
        {
          fileMap,
          factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root, at: "import-lines" },
      );

      const sql = {
        ...graphFromMaps(
          readFileSkeleton(db, "app"),
          {},
          maps.meta,
          { repo: "app" },
        ),
        sql: { db, repo: "app" },
      };

      await run(maps, sql);
    }

    finally {
      db.close();
    }
  });
}

for (const extension of ["js", "ts"]) {
  it(`context merges direct and barrel import positions without losing statement defaults (${extension})`, () => {
    const target = `target.${extension}`;
    const barrel = `barrel.${extension}`;

    return withIndexedFiles(
      {
        [target]: "export function foo() {}\n",
        [barrel]: `export { foo } from './${target}';\n`,
        [`consumer.${extension}`]: [
          `import { foo as fromBarrel } from './${barrel}';`,
          "import {",
          "  foo as direct,",
          `} from './${target}';`,
        ].join("\n"),
      },
      async (maps, sql) => {
        for (const graph of [maps, sql]) {
          const card = await contextCard(graph, {
            direction: "incoming",
            file: target,
            symbol: "foo",
            repo: "app",
          });

          assert.match(
            card,
            /consumer\.[jt]s:1(?::\d+)? import foo import \{ foo as fromBarrel \}/,
          );

          assert.doesNotMatch(card, /consumer\.[jt]s:3(?::\d+)? import/);
        }
      },
    );
  });

  it(`context retains named import and reexport lines after edge merging (${extension})`, () => {
    const type = extension === "ts" ? "type " : "";
    const target = `target.${extension}`;
    const consumer = `consumer.${extension}`;
    const barrel = `barrel.${extension}`;

    return withIndexedFiles(
      {
        [target]: [
          "export function foo() {}",
          extension === "ts"
            ? "export interface Contract { value: string; }"
            : "export class Contract {}",
        ].join("\n"),
        [consumer]: [
          `import { foo } from './${target}';`,
          `import ${type}{ Contract as UsedContract } from './${target}';`,
        ].join("\n"),
        [barrel]: [
          `export { foo as first } from './${target}';`,
          `export ${type}{ Contract as PublicContract } from './${target}';`,
        ].join("\n"),
      },
      async (maps, sql) => {
        assert.equal(maps.fileMap[consumer]!.out.length, 1);
        assert.equal(maps.fileMap[barrel]!.out.length, 1);

        const cards = await Promise.all(
          [maps, sql].map((source) =>
            contextCard(source, {
              direction: "incoming",
              file: target,
              symbol: "Contract",
              repo: "app",
            }),
          ),
        );

        assert.equal(cards[0], cards[1]);

        for (const card of cards) {
          assert.match(
            card,
            /^\s+consumer\.[jt]s:2(?::\d+)? import Contract import (?:type )?\{ Contract as UsedContract \}/m,
          );

          assert.match(
            card,
            /^\s+barrel\.[jt]s:2(?::\d+)? reexport PublicContract\s+export (?:type )?\{ Contract as PublicContract \}/m,
          );

          assert.doesNotMatch(
            card,
            /consumer\.[jt]s:1 import|barrel\.[jt]s:1 reexport/,
          );
        }
      },
    );
  });

  it(`context retains multiline import names when single-line edges merge (${extension})`, () => {
    const target = `target.${extension}`;

    return withIndexedFiles(
      {
        [target]: "export const first = 1;\nexport const second = 2;\n",
        [`consumer.${extension}`]: [
          `import {`,
          "  first,",
          `} from './${target}';`,
          `import { second as local } from './${target}';`,
        ].join("\n"),
      },
      async (maps, sql) => {
        for (const graph of [maps, sql]) {
          const first = await contextCard(graph, {
            direction: "incoming",
            file: target,
            symbol: "first",
            repo: "app",
          });

          const second = await contextCard(graph, {
            direction: "incoming",
            file: target,
            symbol: "second",
            repo: "app",
          });

          assert.match(first, /consumer\.[jt]s:2:3 import first first,/);

          assert.match(
            second,
            /consumer\.[jt]s:4(?::\d+)? import second import \{ second as local \}/,
          );
        }
      },
    );
  });
}
