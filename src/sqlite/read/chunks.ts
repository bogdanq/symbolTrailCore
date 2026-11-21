/** Чтение векторных кандидатов; embedding запроса создаёт потребитель. */
import type { IndexDb } from "../open";
import { hasVectorSearch } from "../vec";
import type { ChunkHit } from "./chunk-types";
import { knnInRepo } from "./chunks/knn";

export type { ChunkHit } from "./chunk-types";

export { readSimilarChunks, type SimilarChunkQuery } from "./chunks/similar";

function allowKey(repo: string, file: string): string {
  return `${repo}\0${file}`;
}

export function countVectorChunksInRepos(db: IndexDb, repos: string[]): number {
  if (repos.length === 0 || !hasVectorSearch(db)) return 0;

  const ph = repos.map(() => "?").join(", ");

  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM chunk_vec WHERE repo IN (${ph})`)
    .get(...repos) as { n: number };

  return row.n;
}

export function readVectorChunks(
  db: IndexDb,
  repos: string[],
  qBlob: Buffer,
  k: number,
  allowList: { repo: string; file: string }[],
  includeTest: boolean,
): ChunkHit[] {
  if (!hasVectorSearch(db)) return [];

  const allow = new Set(allowList.map((row) => allowKey(row.repo, row.file)));
  const testClause = includeTest ? "1" : "f.tag IS NULL";
  const out: ChunkHit[] = [];

  for (const repo of repos) {
    out.push(
      ...knnInRepo(
        db,
        repo,
        qBlob,
        k,
        allow,
        testClause,
      ),
    );
  }

  out.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));

  return out;
}
