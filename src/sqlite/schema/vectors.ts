/** Восстановление векторного индекса после появления необязательного расширения. */
import type { IndexDb } from "../open";
import { withImmediate } from "../tx";
import { publishIndex } from "../publication";
import { vectorExtensionLoaded } from "../connection/vector-extension.ts";
import { flushVectorChanges } from "../write/vectors.ts";
import { EMBEDDING_DIMENSIONS } from "../vector-codec";

const VECTOR_SCHEMA_SQL = `
CREATE VIRTUAL TABLE IF NOT EXISTS chunk_vec USING vec0(
  chunk_id integer primary key,
  embedding float[${EMBEDDING_DIMENSIONS}] distance_metric=cosine,
  repo text partition key
);
`;

/** После установки расширения создаёт индекс и применяет накопленные изменения. */
export function prepareVectorStorage(db: IndexDb): string[] {
  if (!vectorExtensionLoaded(db)) return [];

  let repos: string[] = [];

  withImmediate(db, () => {
    db.exec(VECTOR_SCHEMA_SQL);

    repos = flushVectorChanges(db);

    if (repos.length > 0) publishIndex(db);
  });

  return repos;
}
