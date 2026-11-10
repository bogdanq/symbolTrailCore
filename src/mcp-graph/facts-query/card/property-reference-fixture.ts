/** Ключ и значение одного токена остаются отдельными адресуемыми местами MCP. */
import path from "node:path";
import { buildFactsMap, type FactsMap } from "../../../code-index/fact-graph";
import { buildFileGraph } from "../../../code-index/file-graph";
import { createJavascriptPack } from "../../../code-index/lang";
import { openIndex, writeRepo } from "../../../sqlite/store";
import { graphFromMaps } from "../../load";
import type { GraphData, LoadedIndex } from "../../types";
import { mapsOf, sqlIndex } from "./callers/sql-fixture";
import { withFiles } from "./fixture";

export function withIndexedSource(
  file: string,
  code: string,
  run: (maps: GraphData, sql: LoadedIndex, facts: FactsMap) => Promise<void>,
): Promise<void> {
  return withFiles({ [file]: code }, async (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);

    const maps = graphFromMaps(
      fileMap,
      factsMap,
      { root },
    );

    const db = openIndex(path.join(root, "index.sqlite"));

    try {
      writeRepo(
        db,
        "app",
        mapsOf(maps),
        { root, at: "property-reference-sites" },
      );

      const sql = sqlIndex(db, root);
      maps.meta.version = sql.meta.version;

      await run(
        maps,
        sql,
        factsMap,
      );
    }

    finally {
      db.close();
    }
  });
}
