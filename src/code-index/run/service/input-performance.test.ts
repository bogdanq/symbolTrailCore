import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { it } from "node:test";
import { setTimeout } from "node:timers/promises";
import { createHash } from "node:crypto";
import { fixture } from "./fingerprint-fixture.ts";
import { captureIndexRequest } from "./fingerprint.ts";
import { createIndexRequest, createIndexService } from "./index.ts";
import { WarmSemanticPool } from "../resolve/pool/warm-pool.ts";
import {
  indexDbRelative,
  openIndexRead,
  readParsedFiles,
} from "../../../sqlite/store.ts";

it("читает независимые входы параллельно и один раз захватывает физический файл", async (test) => {
  const request = fixture(test);
  const source = path.join(request.cwd, "a");

  for (let index = 0; index < 40; index += 1) {
    fs.writeFileSync(
      path.join(source, `file-${index}.ts`),
      `export const value = ${index};`,
    );
  }

  fs.symlinkSync(path.join(source, "index.ts"), path.join(source, "linked.ts"));

  const original = fs.promises.readFile;
  const counts = new Map<string, number>();
  let active = 0;
  let maximum = 0;

  test.mock.method(
    fs.promises,
    "readFile",
    async (...args: Parameters<typeof original>) => {
      const file = String(args[0]);

      if (!file.endsWith(".ts")) return original(...args);

      counts.set(file, (counts.get(file) ?? 0) + 1);
      active += 1;
      maximum = Math.max(maximum, active);

      try {
        await setTimeout(2);

        return await original(...args);
      }

      finally {
        active -= 1;
      }
    },
  );

  const prepared = await captureIndexRequest(request);
  assert.equal(prepared.inputs.files.statistics.files, 43);
  assert.ok(maximum > 1, `Одновременных чтений: ${maximum}`);
  assert.ok(maximum <= 16);
  assert.ok([...counts.values()].every((count) => count === 1));
});

it("пустой прогон сервиса использует захваченные входы без синхронных обращений к исходникам", async (test) => {
  const input = fixture(test);
  const reservations: number[] = [];
  const preparePass = WarmSemanticPool.prototype.preparePass;

  test.mock.method(
    WarmSemanticPool.prototype,
    "preparePass",
    function (this: WarmSemanticPool, workers: number) {
      reservations.push(workers);

      return preparePass.call(this, workers);
    },
  );

  const service = createIndexService({
    budget: { jobs: 2, memoryBytes: 2 * 1024 ** 3 },
  });

  test.after(() => service.close());

  const request = createIndexRequest(
    input.roots,
    "empty-pass",
    { cwd: input.cwd, writeCatalog: false },
  );

  await service.index(request, { onEvent: () => {} });
  assert.deepEqual(reservations, [2]);
  let synchronousReads = 0;
  let synchronousStats = 0;
  const readFile = fs.readFileSync;
  const stat = fs.statSync;

  const isSource = (file: unknown) =>
    String(file).toLowerCase().startsWith(input.cwd.toLowerCase()) &&
    String(file).endsWith(".ts");

  test.mock.method(
    fs,
    "readFileSync",
    (...args: Parameters<typeof readFile>) => {
      if (isSource(args[0])) synchronousReads += 1;

      return readFile(...args);
    },
  );

  test.mock.method(
    fs,
    "statSync",
    (...args: Parameters<typeof stat>) => {
      if (isSource(args[0])) synchronousStats += 1;

      return stat(...args);
    },
  );

  syncBuiltinESMExports();

  test.after(() => {
    test.mock.restoreAll();
    syncBuiltinESMExports();
  });

  await service.index(request, { onEvent: () => {} });
  assert.equal(synchronousReads, 0);
  assert.equal(synchronousStats, 0);
  assert.deepEqual(reservations, [2]);

  fs.writeFileSync(
    path.join(input.cwd, "a/index.ts"),
    "export const changed = 2;\n",
  );

  await service.index(request, { onEvent: () => {} });
  assert.equal(synchronousReads, 0);
  assert.equal(synchronousStats, 0);
  assert.deepEqual(reservations, [2, 1]);
});

it("переиндексирует изменённые байты при прежних размере и времени файла", async (test) => {
  const input = fixture(test);
  const file = path.join(input.cwd, "a/index.ts");
  const modified = new Date("2024-01-01T00:00:00.000Z");

  fs.utimesSync(
    file,
    modified,
    modified,
  );

  const before = fs.statSync(file, { bigint: true });

  const service = createIndexService({
    budget: { jobs: 2, memoryBytes: 2 * 1024 ** 3 },
  });

  test.after(() => service.close());

  const request = createIndexRequest(
    input.roots,
    "same-stamp",
    { cwd: input.cwd, writeCatalog: false },
  );

  await service.index(request, { onEvent: () => {} });
  fs.writeFileSync(file, "export const value = 2;\n");

  fs.utimesSync(
    file,
    modified,
    modified,
  );

  const after = fs.statSync(file, { bigint: true });

  assert.equal(after.size, before.size);
  assert.equal(after.mtimeNs, before.mtimeNs);
  await service.index(request, { onEvent: () => {} });

  const db = openIndexRead(
    path.join(input.cwd, indexDbRelative(request.world)),
  );

  try {
    assert.equal(
      readParsedFiles(db, "a").get("index.ts")?.contentHash,
      createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
    );
  }

  finally {
    db.close();
  }
});
