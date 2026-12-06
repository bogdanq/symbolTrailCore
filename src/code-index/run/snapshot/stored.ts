/** Чтение предыдущего снимка и фактов, не затронутых текущим прогоном. */
import * as fs from "fs";
import * as path from "path";
import type { FactsMap } from "../../fact-graph/model/types.ts";
import {
  openIndexRead,
  readBlameFiles,
  readFactsMap,
  readStoredRepoState,
  type IndexDb,
  type StoredRepoState,
} from "../../../sqlite/store.ts";
import { selectIndexChange, type IndexChange } from "./changes.ts";
import { invalidateDependents } from "./dependents.ts";
import type { SnapshotInput } from "./work.ts";
import { indexExclusions } from "../../file-graph/index-path.ts";

export type SnapshotStored = {
  prev: StoredRepoState;
  change: IndexChange;
  storedBlame: { file: string; sha: string }[];
};

/** Нет файла или строки репо — полный прогон. Handle закрывается до парсинга. */
export function loadStored(
  input: SnapshotInput,
  extensions: readonly string[],
  reader?: IndexDb,
): SnapshotStored | undefined {
  if (!input.dbPath) return undefined;

  const resolved = path.resolve(input.dbPath);

  if (!fs.existsSync(resolved)) return undefined;

  const exclusions = indexExclusions(input.exclude);
  let db = reader;

  try {
    db ??= openIndexRead(resolved);
    const prev = readStoredRepoState(db, input.name);

    if (!prev) return undefined;

    const storedBlame = readBlameFiles(db, input.name);

    const change = selectIndexChange({
      root: input.path,
      extensions,
      prev,
      storedBlame,
      resolution: input,
      exclusions,
    });

    if (change.kind === "delta") {
      change.plan = invalidateDependents(
        db,
        input.name,
        prev,
        change.fileIds,
        change.plan,
      );
    }

    return { prev, change, storedBlame };
  }

  catch {
    return undefined;
  }

  finally {
    if (!reader) db?.close();
  }
}

/** Seed — факты вне dirty id. Читать extractOnly нельзя: mergeSeedFacts их как раз пропускает. */
export function readSeedFacts(
  dbPath: string,
  repoName: string,
  skipFiles: readonly string[],
): FactsMap {
  const db = openIndexRead(path.resolve(dbPath));

  try {
    return readFactsMap(
      db,
      repoName,
      { skipFiles },
    );
  }

  finally {
    db.close();
  }
}
