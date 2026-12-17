/** Одинаковые запросы к исходным картам и опубликованному индексу. */
import type { FactsMap } from "../../../../code-index/fact-graph/index.ts";
import { openIndex, writeRepo } from "../../../../sqlite/store.ts";
import { graphFromMaps } from "../../../load.ts";
import type { QuerySource } from "../../../types.ts";
import { withFiles } from "../fixture.ts";
import { indexSources } from "../returned-candidate-fixture.ts";
import { mapsOf, sqlIndex } from "./sql-fixture.ts";

export function withSources(
  files: Record<string, string>,
  check: (
    sources: readonly [QuerySource, QuerySource],
    facts: FactsMap,
  ) => void,
): Promise<void> {
  return withFiles(files, async (root) => {
    const { fileMap, factsMap } = indexSources(root);

    const maps = graphFromMaps(
      fileMap,
      factsMap,
      { root },
    );

    const db = openIndex(":memory:");

    try {
      writeRepo(
        db,
        "app",
        mapsOf(maps),
        { root, at: "usage-targets" },
      );

      const sql = sqlIndex(db, root);
      maps.meta.version = sql.meta.version;
      check([maps, sql], factsMap);
    }

    finally {
      db.close();
    }
  });
}
