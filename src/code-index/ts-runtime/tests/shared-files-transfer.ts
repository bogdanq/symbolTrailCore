import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { Worker } from "node:worker_threads";
import { createSharedFiles, openSharedFiles } from "../shared-files.ts";
import { fixture } from "./shared-files-fixture.ts";

it("gives equal inputs a stable digest and distinguishes paths and byte changes", (test) => {
  const root = fixture(test);
  const first = path.join(root, "first.ts");
  const second = path.join(root, "second.ts");
  fs.writeFileSync(first, "one");
  fs.writeFileSync(second, "two");
  const snapshot = createSharedFiles([first, second]);
  const reordered = createSharedFiles([second, first, second]);
  assert.equal(snapshot.digest, reordered.digest);
  assert.deepEqual(snapshot.files, reordered.files);
  assert.notEqual(snapshot.digest, createSharedFiles([first]).digest);
  fs.writeFileSync(second, "six");
  const changed = createSharedFiles([first, second]);
  assert.notEqual(snapshot.digest, changed.digest);
  assert.notEqual(snapshot.files[1]![3], changed.files[1]![3]);
});

it("shares the same source backing bytes with another thread", async (test) => {
  const root = fixture(test);
  const file = path.join(root, "source.ts");
  fs.writeFileSync(file, "shared");
  const snapshot = createSharedFiles([file]);

  const worker = new Worker(
    `const { parentPort, workerData } = require('node:worker_threads');
     const bytes = new Uint8Array(workerData.bytes);
     parentPort.postMessage({ shared: workerData.bytes instanceof SharedArrayBuffer,
       text: Buffer.from(bytes).toString('utf8') });
     parentPort.once('message', () => {
       Atomics.store(bytes, 0, 83);
       parentPort.postMessage('changed');
     });`,
    { eval: true, workerData: snapshot },
  );

  test.after(() => worker.terminate());

  const first = await new Promise<unknown>((resolve, reject) => {
    worker.once("message", resolve);
    worker.once("error", reject);
  });

  assert.deepEqual(first, { shared: true, text: "shared" });

  const changed = new Promise<void>((resolve, reject) => {
    worker.once("message", () => resolve());
    worker.once("error", reject);
  });

  // Только эта проверка намеренно меняет снимок, доказывая отсутствие копии между потоками.
  worker.postMessage("change");
  await changed;
  assert.equal(openSharedFiles(snapshot).readFile(file), "Shared");
});

it("handles an empty snapshot and preserves failures while capturing files", (test) => {
  const root = fixture(test);
  const snapshot = createSharedFiles([]);
  assert.equal(snapshot.bytes.byteLength, 0);
  assert.equal(openSharedFiles(snapshot).has(root), false);
  assert.equal(snapshot.digest, createSharedFiles([]).digest);

  assert.throws(() => createSharedFiles([path.join(root, "missing.ts")]), {
    code: "ENOENT",
  });
});
