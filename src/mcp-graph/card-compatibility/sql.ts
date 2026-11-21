/** SQLite публикует те же карты и сохраняет идентичность мира для старых курсоров. */
import {
  openIndex,
  readFileSkeleton,
  readLibs,
  writeRepo,
} from "../../sqlite/store.ts";
import { graphFromMaps, indexFromMaps } from "../load.ts";
import type { LoadedIndex } from "../types.ts";

export async function withSql<T>(
  maps: LoadedIndex,
  run: (index: LoadedIndex) => Promise<T>,
): Promise<T> {
  const db = openIndex(":memory:");

  try {
    for (const graph of maps.graphs) {
      writeRepo(
        db,
        graph.repo!,
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          gitMap: graph.gitMap!,
          issueMap: graph.issueMap!,
          chunkMap: { chunks: [] },
          libs: graph.libs ?? [],
        },
        { root: graph.meta.root, at: "card-compatibility-sql-v1" },
      );
    }

    const graphs = maps.graphs.map((graph) => {
      const repo = graph.repo!;

      return {
        ...graphFromMaps(
          readFileSkeleton(db, repo),
          {},
          graph.meta,
          { repo, libs: readLibs(db, repo) },
        ),
        sql: { db, repo },
      };
    });

    const index = {
      ...indexFromMaps(graphs, maps.meta),
      db,
      dbPath: ":memory:",
    };

    return await run(index);
  }

  finally {
    db.close();
  }
}
