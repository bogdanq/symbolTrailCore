/** Полная схема новой базы; порядок учитывает таблицы, индексы и триггеры. */
import {
  REPOSITORY_SCHEMA_SQL,
  REPOSITORY_READ_INDEXES,
} from "./repository.ts";
import { FACT_TABLES_SQL } from "./fact-tables.ts";
import { FACT_INDEXES } from "./fact-indexes.ts";
import { FACT_REFCOUNTS_SQL } from "./fact-refcounts.ts";
import { FACT_VIEW_SQL } from "./fact-view.ts";
import { HISTORY_SCHEMA_SQL } from "./history.ts";
import { CHUNK_SCHEMA_SQL } from "./chunks.ts";
import { CACHE_SCHEMA_SQL } from "./cache.ts";

export const SCHEMA_VERSION = 26;

export const SCHEMA_SQL = `
CREATE TABLE schema_meta (
  version INTEGER NOT NULL
) STRICT;

${REPOSITORY_SCHEMA_SQL}
${REPOSITORY_READ_INDEXES.map((index) => `${index.sql};`).join("\n")}
${FACT_TABLES_SQL}
${FACT_INDEXES.map((index) => `${index.sql};`).join("\n")}
${FACT_REFCOUNTS_SQL}
${FACT_VIEW_SQL}
${HISTORY_SCHEMA_SQL}
${CHUNK_SCHEMA_SQL}
${CACHE_SCHEMA_SQL}
INSERT INTO schema_meta(version) VALUES (${SCHEMA_VERSION});
`;
