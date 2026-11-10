import assert from "node:assert/strict";
import fs from "node:fs";
import { it } from "node:test";
import {
  openSharedFiles,
  sharedByteLength,
} from "../../ts-runtime/shared-files.ts";
import { fixture, hash, known } from "./sources-fixture.ts";
import { SourceRegistry } from "./sources.ts";

it("rejects a file that changes while its uncached source is read", (test) => {
  const write = fixture(test);
  const file = write("index.ts", "before");
  const read = fs.readFileSync;

  test.mock.method(
    fs,
    "readFileSync",
    (name: fs.PathOrFileDescriptor) => {
      const bytes = read(name);
      fs.writeFileSync(file, "after!");

      return bytes;
    },
  );

  assert.throws(
    () => new SourceRegistry().get({ files: [file], versions: [] }),
    /Source changed while preparing shared files/,
  );
});

it("counts one adopted backing buffer once even when distinct paths share it", (test) => {
  const write = fixture(test);
  const first = write("first.ts", "same");
  const second = write("second.ts", "same");
  const bytes = new Uint8Array(new SharedArrayBuffer(4));
  bytes.set(Buffer.from("same"));
  const registry = new SourceRegistry(4);

  const snapshot = registry.get(
    known([
      [first, "same"],
      [second, "same"],
    ]),
    (file) => ({ path: file, hash: hash("same"), bytes }),
  );

  assert.equal(snapshot.files.length, 2);
  assert.equal(sharedByteLength(snapshot), 4);
  assert.equal(registry.stats.bytes, 4);
  assert.equal(registry.stats.count, 1);
});

it("bounds retained generation metadata while unchanged files keep their shared blocks", (test) => {
  const write = fixture(test);
  const stable = write("stable.ts", "stable");
  const changed = write("changed.ts", "A");
  const registry = new SourceRegistry(1024);

  const firstPlan = known([
    [stable, "stable"],
    [changed, "A"],
  ]);

  const first = registry.get(firstPlan);

  const backing = registry.reuse(
    first.files.find(([file]) => file.endsWith("stable.ts"))![0],
    hash("stable"),
  )!.bytes.buffer;

  for (let index = 1; index < 20; index += 1) {
    const text = String.fromCharCode(65 + index);
    fs.writeFileSync(changed, text);

    const snapshot = registry.get(
      known([
        [stable, "stable"],
        [changed, text],
      ]),
    );

    const file = snapshot.files.find(([file]) =>
      file.endsWith("stable.ts"),
    )![0];

    assert.equal(registry.reuse(file, hash("stable"))?.bytes.buffer, backing);
  }

  assert.equal(registry.stats.count, 16);
  assert.equal(registry.stats.bytes, 22);
  assert.equal(openSharedFiles(first).readFile(changed), "A");
  fs.writeFileSync(changed, "A");
  const restored = registry.get(firstPlan);
  assert.notEqual(restored, first);
  assert.equal(registry.stats.count, 16);
});
