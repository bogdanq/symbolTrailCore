import type { Fact } from "../../../../src/code-index/fact-graph/index.ts";
import type { IndexDb, RepoMaps } from "../../../../src/sqlite/store.ts";
import { writeFacts } from "../../../../src/sqlite/write/facts.ts";
import { prepareWriters } from "../../../../src/sqlite/write/writers.ts";

/** Дополняет SQL-фикстуру через writer, включая словари и строки объявлений. */
export function seedFacts(
  db: IndexDb,
  repo: string,
  factsMap: Record<string, { facts: Fact[] }>,
): void {
  const maps: RepoMaps = {
    fileMap: {},
    factsMap,
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };

  db.transaction(() => {
    writeFacts(
      prepareWriters(db),
      repo,
      maps,
      Object.keys(factsMap),
      new Map(),
    );
  })();
}
