/** callers выбирает библиотечную цель по карточке, сохраняя адрес выбранного места. */
import assert from "node:assert/strict";
import { extractFacts } from "../../../../code-index/lang";
import type { LibCard } from "../../../../code-index/fact-graph";
import { openIndex, readLibs, writeRepo } from "../../../../sqlite/store";
import { graphFromMaps } from "../../../load";
import type { GraphData, LoadedIndex } from "../../../types";
import { withFiles } from "../fixture";
import { mapsOf, sqlIndex } from "./sql-fixture";

export const NAME = "childForFieldName";

export const LIBRARIES: [LibCard, LibCard, LibCard] = [
  {
    pkg: "tree-sitter",
    name: NAME,
    signature: "childForFieldName(fieldName: string): SyntaxNode | null",
  },
  { pkg: "other-parser", name: NAME, signature: "childForFieldName(): void" },
  {
    pkg: "tree-sitter",
    name: NAME,
    signature: "childForFieldName(index: number): SyntaxNode | null",
  },
];

export const SOURCE = `function host(spec) {
  spec.childForFieldName("alias");
  spec.childForFieldName("name");
}
`;

export async function withLibrarySources(
  sources: Record<string, string>,
  run: (maps: GraphData, sql: LoadedIndex) => void | Promise<void>,
  options: { libraries?: LibCard[]; setup?: (maps: GraphData) => void } = {},
): Promise<void> {
  return withFiles(sources, async (root, paths) => {
    const libraries = options.libraries ?? LIBRARIES;

    const fileMap = Object.fromEntries(
      Object.keys(sources).map((file) => [
        file,
        { id: file, absPath: paths[file], in: [], out: [], exports: {} },
      ]),
    );

    const factsMap = Object.fromEntries(
      Object.entries(sources).map(([file, source]) => {
        const facts = extractFacts(source, file).facts;

        for (const fact of facts) {
          if (fact.name !== NAME || fact.role === "decl") continue;

          const i =
            fact.object === "other" ? 1 : fact.object === "numeric" ? 2 : 0;

          const card = libraries[i];
          assert.ok(card);
          fact.lib = { pkg: card.pkg, name: card.name, i };
        }

        return [file, { facts }];
      }),
    );

    const maps = graphFromMaps(
      fileMap,
      factsMap,
      { root },
      { libs: libraries },
    );

    options.setup?.(maps);

    const db = openIndex(":memory:");

    try {
      writeRepo(
        db,
        "app",
        { ...mapsOf(maps), libs: maps.libs ?? libraries },
        { root, at: "library-callers" },
      );

      const sql = sqlIndex(db, root);
      const sqlGraph = sql.graphs[0];
      assert.ok(sqlGraph);
      sqlGraph.libs = readLibs(db, "app");
      maps.meta.version = sql.meta.version;

      await run(maps, sql);
    }

    finally {
      db.close();
    }
  });
}
