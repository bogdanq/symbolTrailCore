/** Фикстуры записи и проверки жизненного цикла адресного словаря. */
import assert from "node:assert/strict";
import {
  decl,
  fact,
  project,
} from "../../mcp-graph/facts-query/card/fixture.ts";
import {
  readFactsMap,
  writeRepo,
  type IndexDb,
  type RepoMaps,
  type RepoWritePlan,
} from "../store.ts";

export const FILE = "entry.ts";
export const REPETITIONS = 128;
export const MAX_STRINGS = 16;

export function fixture(name = "original", file = FILE): RepoMaps {
  const target = decl(
    file,
    name,
    1,
  );

  const use = fact(
    file,
    "call",
    "use",
    2,
    {
      parent: target.symbol,
      inFunction: target.symbol,
      inClass: "shared-class",
      origin: { file, symbol: target.symbol },
      binding: { file, symbol: target.symbol },
    },
  );

  const graph = project({ [file]: [target, use] });

  return {
    fileMap: graph.fileMap,
    factsMap: graph.factsMap,
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

export function plan(files: string[], resolve: string[] = []): RepoWritePlan {
  return { files, resolve, edges: [], exports: [], blame: [] };
}

export function save(
  db: IndexDb,
  repo: string,
  maps: RepoMaps,
  selection?: RepoWritePlan,
): void {
  writeRepo(
    db,
    repo,
    maps,
    { root: `/${repo}`, at: "test", configuration: {} },
    selection,
  );
}

export function stringCount(db: IndexDb): number {
  const row = db.prepare("SELECT count(*) AS count FROM fact_string").get() as {
    count: number;
  };

  return row.count;
}

export function identities(db: IndexDb, repo: string): unknown[] {
  return db
    .prepare(
      "SELECT id, file_id, symbol_id FROM fact_data WHERE repo = ? ORDER BY id",
    )
    .all(repo);
}

export function assertNeighbor(
  db: IndexDb,
  expected: RepoMaps,
  before: unknown[],
): void {
  assert.deepEqual(identities(db, "other"), before);
  assert.deepEqual(readFactsMap(db, "other"), expected.factsMap);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
}
