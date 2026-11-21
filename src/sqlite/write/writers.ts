/** Сборка зависимостей записи; SQL принадлежит предметным группам statements. */
import type { IndexDb } from "../open";
import { prepareFactWriters } from "./statements/facts.ts";
import type { FactReferences } from "./fact-references";
import { prepareFileWriters } from "./statements/files.ts";
import { prepareRepoWriters } from "./statements/repos.ts";
import { prepareFileRelationWriters } from "./statements/file-relations.ts";
import { prepareHistoryWriters } from "./statements/history.ts";
import { prepareChunkWriters } from "./statements/chunks.ts";

export function prepareWriters(db: IndexDb, references?: FactReferences) {
  return {
    db,
    ...prepareFactWriters(db, references),
    ...prepareRepoWriters(db),
    ...prepareFileWriters(db),
    ...prepareFileRelationWriters(db),
    ...prepareHistoryWriters(db),
    ...prepareChunkWriters(db),
  };
}

export type Writers = ReturnType<typeof prepareWriters>;
