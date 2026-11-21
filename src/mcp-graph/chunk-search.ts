/** Семантические кандидаты SQLite ранжируются только по расстоянию векторов. */
import { EMBED_DIM, embed } from "../code-index/chunk";
import {
  countVectorChunksInRepos,
  readVectorChunks,
  readSimilarChunks,
  type IndexDb,
  type SimilarChunkQuery,
} from "../sqlite/store";
import type { SqlChunkRow } from "./chunk-search/types";

export type { SqlChunkRow } from "./chunk-search/types";

function embeddingBlob(vec: number[]): Buffer {
  if (vec.length !== EMBED_DIM) {
    throw new Error(
      `query embedding length ${vec.length}, expected ${EMBED_DIM}`,
    );
  }

  const f32 = Float32Array.from(vec);

  return Buffer.from(
    f32.buffer,
    f32.byteOffset,
    f32.byteLength,
  );
}

export type RankSqlOpts = {
  phrase: string;
  /** Пары repo+file до ранга; пустой список → нет кандидатов. */
  allow: { repo: string; file: string }[];
  includeTest: boolean;
  limit?: number;
};

/** Без индексных векторов нет кандидатов; текстовые совпадения не подмешиваются. */
export async function rankChunksSql(
  db: IndexDb,
  opts: RankSqlOpts,
): Promise<SqlChunkRow[]> {
  if (opts.allow.length === 0 || !opts.phrase.trim()) return [];

  const limit = opts.limit ?? 40;
  const repos = [...new Set(opts.allow.map((a) => a.repo))];

  if (limit <= 0 || countVectorChunksInRepos(db, repos) === 0) return [];

  const vectors = readVectorChunks(
    db,
    repos,
    embeddingBlob(await embed(opts.phrase, { query: true })),
    limit,
    opts.allow,
    opts.includeTest,
  );

  vectors.sort((left, right) => {
    const distance = (left.distance ?? 0) - (right.distance ?? 0);

    if (distance !== 0) return distance;

    if (left.file !== right.file) return left.file.localeCompare(right.file);

    if (left.line !== right.line) return left.line - right.line;

    return left.repo.localeCompare(right.repo);
  });

  return vectors.slice(0, limit).map((row) => ({
    repo: row.repo,
    file: row.file,
    symbol: row.symbol,
    line: row.line,
    text: row.text,
    score: 1 - (row.distance ?? 0),
  }));
}

export type SimilarSqlOpts = SimilarChunkQuery;

/** Преобразование расстояния в score относится к слою ранжирования. */
export function similarChunksSql(
  db: IndexDb,
  opts: SimilarSqlOpts,
): SqlChunkRow[] {
  return readSimilarChunks(db, opts).map((row) => ({
    repo: row.repo,
    file: row.file,
    symbol: row.symbol,
    line: row.line,
    text: row.text,
    score: 1 - (row.distance ?? 0),
  }));
}
