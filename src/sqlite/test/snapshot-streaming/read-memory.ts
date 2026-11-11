/** Отдельный процесс проверяет лимит heap независимо от памяти раннера. */
import assert from "node:assert/strict";
import { openIndexRead, readFactsMap } from "../../store.ts";
import { CANDIDATE_FILE } from "../../target-candidates.support.ts";
import {
  BULK_FACT_COUNT,
  assertNoTemporaryTables,
  largeSkipFiles,
} from "./fixture.ts";

const database = process.argv[2];
assert.ok(database, "Нужен путь к базе снимка");
const db = openIndexRead(database);

try {
  const file = readFactsMap(
    db,
    "app",
    { skipFiles: largeSkipFiles() },
  )[CANDIDATE_FILE];

  assert.ok(file, "Снимок должен содержать файл с фактами");
  assert.equal(file.facts.length, BULK_FACT_COUNT);
  assert.equal(file.facts[0]?.line, 1);
  assert.equal(file.facts[file.facts.length - 1]?.line, BULK_FACT_COUNT);
  assertNoTemporaryTables(db);
}

finally {
  db.close();
}
