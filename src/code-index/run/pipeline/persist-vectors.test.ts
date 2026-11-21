/** Отдельный процесс подменяет модель; запись и повторное чтение SQLite настоящие. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { it } from "node:test";

const SCRIPT = `
const assert = require('node:assert/strict');
const Module = require('node:module');
const { openIndex, hasVectorSearch, readPublication } = require('./src/sqlite/store.ts');
const { writeRepo } = require('./src/sqlite/store.ts');
const { sqlRefactorMaps } = require('./src/sqlite/test/sql-refactor.ts');
const db = openIndex(':memory:');
if (!hasVectorSearch(db)) { db.close(); process.stdout.write('skip'); process.exit(0); }
const mode = process.argv[1];
const embedding = Array.from({ length: 768 }, (_, i) => Number(i === 0));
const chunk = { file: 'a.ts', symbol: 'a.ts/run', line: 1,
  span_start: 0, span_end: 3, text: 'old' };
const maps = sqlRefactorMaps(['a.ts']);
maps.chunkMap.chunks = [chunk];
const meta = { root: '/sql-refactor', at: 'one' };
writeRepo(db, 'app', maps, meta);
let calls = 0;
let text = 'old';
const load = Module._load;

// Подмена действует только в этом процессе и не меняет исходники модели.
Module._load = function(request, parent, main) {
  if (request.endsWith('/build-chunks.ts')) {
    return { buildChunkMap: async (inputs) => {
      assert.equal(db.inTransaction, false);
      calls++;
      if (mode === 'empty') return { chunks: [chunk] };
      if (calls > 1) assert.equal(inputs.factsMap['a.ts'].facts[0].name, 'fresh');
      const previous = text;
      if (calls === 1 || mode === 'churn') {
        text = 'revision-' + calls;
        const fresh = sqlRefactorMaps(['a.ts']);
        fresh.factsMap['a.ts'] = { facts: [{ role: 'decl', name: 'fresh',
          symbol: 'a.ts/run', line: 1, declKind: 'function' }] };
        fresh.chunkMap.chunks = [{ ...chunk, text }];
        writeRepo(db, 'app', fresh, meta);
      }
      return { chunks: [{ ...chunk, text: previous, embedding }] };
    }};
  }
  return load.apply(this, arguments);
};

const { fillVectors } = require('./src/code-index/run/pipeline/persist-vectors.ts');
(async () => {
  try {
    const publication = readPublication(db);
    if (mode === 'churn') {
      await assert.rejects(fillVectors(db, 'app', maps.fileMap, maps.factsMap),
        /повторите индексирование/);
      assert.equal(calls, 3);
      assert.deepEqual(db.prepare('SELECT chunk_id FROM chunk_vec').all(), []);
    } else {
      const written = await fillVectors(db, 'app', maps.fileMap, maps.factsMap);
      assert.equal(written, mode === 'empty' ? 0 : 1);
      assert.equal(calls, mode === 'empty' ? 1 : 2);
      if (mode === 'empty') assert.equal(readPublication(db), publication);
      else {
        const rows = db.prepare('SELECT c.text FROM chunk c JOIN chunk_vec v ON v.chunk_id=c.id').all();
        assert.deepEqual(rows, [{ text: 'revision-1' }]);
      }
    }
    assert.equal(db.inTransaction, false);
  } finally { db.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
`;

for (const [mode, description] of [
  ["retry", "перечитывает свежие факты и повторяет устаревшие векторы"],
  ["churn", "ограничивает повторы при непрерывном изменении чанка"],
  ["empty", "не считает чанк без embedding записанным вектором"],
]) {
  it(description, (t) => {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "--eval", SCRIPT, mode],
      { encoding: "utf8", timeout: 30000 },
    );

    if (result.stdout === "skip") {
      t.skip("sqlite-vec недоступен");

      return;
    }

    assert.equal(
      result.status,
      0,
      result.stderr ||
        result.error?.message ||
        "Дочерний процесс завершился ошибкой",
    );
  });
}
