import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { SimilarPage } from "../src/api/symbols/types.ts";
import type { PageQuery } from "./page.ts";

const ELIGIBLE = `NOT (c.file = :file AND c.symbol IS :symbol) AND f.tag IS NULL`;
const MAX_KNN_SIZE = 4096;

const NEIGHBOR_NAME = `COALESCE((SELECT d.name FROM fact d WHERE d.repo = c.repo
  AND d.file = c.file AND d.symbol = c.symbol AND d.role = 'decl'
  ORDER BY d.line, d.id LIMIT 1), c.symbol, c.file)`;

type Neighbor = {
  id: number;
  file: string;
  symbol: string | null;
  line: number;
  distance: number;
  cutoff: number;
  name: string;
};

export function readSimilar(
  db: IndexDb,
  repo: string,
  file: string,
  symbol: string,
  query: PageQuery,
): SimilarPage {
  const args = { repo, file, symbol };

  const self = db
    .prepare<typeof args, { embedding: Uint8Array }>(
      `
    SELECT v.embedding FROM chunk c JOIN chunk_vec v ON v.chunk_id = c.id
    WHERE c.repo = :repo AND c.file = :file AND c.symbol = :symbol
  `,
    )
    .get(args);

  const base = {
    items: [],
    total: 0,
    page: query.page,
    pageSize: query.pageSize,
  };

  if (!self) return { ...base, hasVector: false };

  const count = db
    .prepare<typeof args, { n: number; eligible: number }>(
      `
    SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN ${ELIGIBLE} THEN 1 ELSE 0 END), 0) AS eligible
    FROM chunk c JOIN chunk_vec v ON v.chunk_id = c.id
    JOIN file f ON f.repo = c.repo AND f.id = c.file WHERE c.repo = :repo
  `,
    )
    .get(args);

  if (!count) throw new Error("count");

  const offset = query.page * query.pageSize;

  if (offset >= count.eligible)
    return { ...base, total: count.eligible, hasVector: true };

  const statement = db.prepare<
    typeof args & {
      embedding: Buffer;
      k: number;
      limit: number;
      offset: number;
    },
    Neighbor
  >(`WITH knn AS MATERIALIZED (
    SELECT chunk_id, distance FROM chunk_vec
    WHERE embedding MATCH :embedding AND k = :k AND repo = :repo
  ) SELECT c.id, c.file, c.symbol, c.line, knn.distance,
    (SELECT MAX(distance) FROM knn) AS cutoff,
    ${NEIGHBOR_NAME} AS name
    FROM knn JOIN chunk c ON c.id = knn.chunk_id
    JOIN file f ON f.repo = c.repo AND f.id = c.file
    WHERE ${ELIGIBLE} ORDER BY knn.distance, c.id LIMIT :limit OFFSET :offset
  `);

  let k = Math.min(
    count.n,
    offset + query.pageSize + (count.n - count.eligible) + 1,
  );

  let rows: Neighbor[];

  // Expand through tied distances so a changing KNN window cannot reorder pages.
  while (true) {
    if (k > MAX_KNN_SIZE) {
      rows = db
        .prepare<
          typeof args & { embedding: Buffer; limit: number; offset: number },
          Neighbor
        >(
          `
        SELECT c.id, c.file, c.symbol, c.line, 0 AS cutoff,
          vec_distance_cosine(v.embedding, :embedding) AS distance, ${NEIGHBOR_NAME} AS name
        FROM chunk c JOIN chunk_vec v ON v.chunk_id = c.id
        JOIN file f ON f.repo = c.repo AND f.id = c.file
        WHERE c.repo = :repo AND ${ELIGIBLE}
        ORDER BY distance, c.id LIMIT :limit OFFSET :offset
      `,
        )
        .all({
          ...args,
          embedding: Buffer.from(self.embedding),
          limit: query.pageSize,
          offset,
        });

      break;
    }

    rows = statement.all({
      ...args,
      embedding: Buffer.from(self.embedding),
      k,
      limit: query.pageSize,
      offset,
    });

    const last = rows.at(-1);

    if (k >= count.n || !last || last.distance < last.cutoff) break;

    k = Math.min(count.n, k * 2);
  }

  return {
    items: rows.map((row) => ({
      id: row.id,
      file: row.file,
      symbol: row.symbol,
      line: row.line,
      name: row.name,
      score: 1 - (Number.isFinite(row.distance) ? row.distance : 0),
    })),
    total: count.eligible,
    page: query.page,
    pageSize: query.pageSize,
    hasVector: true,
  };
}
