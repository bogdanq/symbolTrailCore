/** Восстановление синтаксиса и очистка производных рёбер перед связыванием мира. */
import { readParsedFiles, type IndexDb } from "../../../sqlite/store.ts";
import { bindParsedFiles } from "../parse/cache.ts";
import type { SnapshotWork } from "./work.ts";

export function restoreWorldSyntax(work: SnapshotWork, db: IndexDb) {
  const parsed = work.syntax
    ? new Map(Object.entries(work.syntax))
    : readParsedFiles(
        db,
        work.name,
        { metadataOnly: true },
      );

  bindParsedFiles(work.fileMap, parsed);
  work.syntax = Object.fromEntries(parsed);

  for (const node of Object.values(work.fileMap)) {
    node.out = [];
    node.in = [];
    node.exports = {};
  }

  work.imports = {};
  work.drafts = {};

  for (const [fileId, row] of parsed) {
    work.imports[fileId] = row.imports;
    work.drafts[fileId] = row.draft;
  }

  return parsed;
}
