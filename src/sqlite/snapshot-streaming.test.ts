/** Большой снимок читается в ограниченной памяти с прежними фактами и карточками. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { openIndex, readFactsMap, writeRepo } from "./store.ts";
import { CANDIDATE_FILE, CANDIDATE_META } from "./target-candidates.support.ts";
import {
  RECOVERY_FACT_COUNT,
  assertNoTemporaryTables,
  bulkSnapshot,
  largeSkipFiles,
  multiBatchSnapshot,
  recoverySnapshot,
} from "./test/snapshot-streaming/fixture.ts";

const HEAP_LIMIT_MIB = 128;
const CHILD_TIMEOUT_MS = 30_000;
// @ts-expect-error — тесты выполняются как ESM через tsx при module: commonjs.
const moduleUrl = import.meta.url;

const script = fileURLToPath(
  new URL("./test/snapshot-streaming/read-memory.ts", moduleUrl),
);

const loader = fileURLToPath(
  new URL("../../node_modules/tsx/dist/loader.mjs", moduleUrl),
);

it("читает большой снимок в процессе с ограничением heap 128 MiB", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "facts-memory-"));
  const file = path.join(directory, "index.sqlite");
  const db = openIndex(file);

  t.after(() => {
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  writeRepo(
    db,
    "app",
    bulkSnapshot(),
    CANDIDATE_META,
  );

  assertMemoryRead(file);
});

it("сохраняет порядок, кандидатов, карточки и фильтры при чтении нескольких пакетов", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const { maps, declaration } = multiBatchSnapshot();
  const skipFiles = largeSkipFiles();
  const expected = maps.factsMap;

  writeRepo(
    db,
    "app",
    maps,
    CANDIDATE_META,
  );

  assert.deepEqual(readFactsMap(db, "app"), expected);

  assert.deepEqual(
    readFactsMap(
      db,
      "app",
      { skipFiles },
    ),
    expected,
  );

  assert.deepEqual(
    readFactsMap(
      db,
      "app",
      { declarationsOnly: true, skipFiles },
    ),
    { [CANDIDATE_FILE]: { facts: [declaration] } },
  );

  assert.deepEqual(
    readFactsMap(
      db,
      "app",
      { skipFiles: [...skipFiles, CANDIDATE_FILE] },
    ),
    {},
  );

  assertNoTemporaryTables(db);
});

for (const line of [1, RECOVERY_FACT_COUNT]) {
  const stage = line === 1 ? "первом" : "хвостовом";

  it(`освобождает курсор и временный фильтр после ошибки в ${stage} пакете`, (t) => {
    const db = openIndex(":memory:");
    t.after(() => db.close());
    const maps = recoverySnapshot();
    const skipFiles = largeSkipFiles();

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
    );

    db.prepare("UPDATE fact_data SET args_json = 'invalid' WHERE line = ?").run(
      line,
    );

    assert.throws(
      () =>
        readFactsMap(
          db,
          "app",
          { skipFiles },
        ),
      /Invalid stored fact arguments/,
    );

    assertNoTemporaryTables(db);
    db.exec("UPDATE fact_data SET args_json = NULL");

    assert.deepEqual(
      readFactsMap(
        db,
        "app",
        { skipFiles },
      ),
      maps.factsMap,
    );
  });
}

function assertMemoryRead(database: string): void {
  const result = spawnSync(
    process.execPath,
    [
      `--max-old-space-size=${HEAP_LIMIT_MIB}`,
      "--import",
      loader,
      script,
      database,
    ],
    { cwd: os.tmpdir(), encoding: "utf8", timeout: CHILD_TIMEOUT_MS },
  );

  assert.equal(
    result.status,
    0,
    result.stderr || result.error?.message || "Ограниченный процесс завершился",
  );
}
