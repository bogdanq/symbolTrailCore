import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import {
  openSharedFiles,
  sharedBuffers,
  sharedByteLength,
} from "../../ts-runtime/shared-files.ts";
import { fixture, known } from "./sources-fixture.ts";
import { SourceRegistry } from "./sources.ts";

it("reuses the same shared buffer for known versions without reading their contents again", (test) => {
  const write = fixture(test);
  const first = write("first.ts", "first");
  const second = write("second.ts", "second");

  const plan = known([
    [first, "first"],
    [second, "second"],
  ]);

  const registry = new SourceRegistry();
  const snapshot = registry.get(plan);

  test.mock.method(
    fs,
    "readFileSync",
    () => {
      throw new Error("A known shared source version must not be read again");
    },
  );

  const reused = registry.get({
    files: [second, first, first],
    versions: [...plan.versions].reverse(),
  });

  assert.equal(reused, snapshot);
  assert.equal(sharedBuffers(reused)[0], sharedBuffers(snapshot)[0]);

  assert.deepEqual(registry.stats, {
    hits: 1,
    misses: 1,
    bytes: 11,
    count: 1,
  });
});

it("content-checks unknown versions and detects same-size changes with preserved timestamps", (test) => {
  const write = fixture(test);
  const file = write("index.ts", "before");
  const registry = new SourceRegistry();
  const plan = { files: [file], versions: [] };
  const first = registry.get(plan);
  assert.equal(registry.get(plan), first);
  const previous = fs.statSync(file);
  fs.writeFileSync(file, "after!");

  fs.utimesSync(
    file,
    previous.atime,
    previous.mtime,
  );

  const changed = registry.get(plan);

  assert.notEqual(sharedBuffers(changed)[0], sharedBuffers(first)[0]);
  assert.notEqual(changed.digest, first.digest);
  assert.equal(openSharedFiles(first).readFile(file), "before");
  assert.equal(openSharedFiles(changed).readFile(file), "after!");
  assert.equal(registry.stats.hits, 1);
  assert.equal(registry.stats.misses, 2);
});

it("distinguishes new paths and alias sets even when their contents are equal", (test) => {
  const write = fixture(test);
  const first = write("first.ts", "same");
  const second = write("second.ts", "same");
  const alias = path.join(path.dirname(first), "alias.ts");
  fs.symlinkSync(first, alias);
  const registry = new SourceRegistry();
  const original = registry.get(known([[first, "same"]]));
  const renamed = registry.get(known([[second, "same"]]));

  const extended = registry.get(
    known([
      [first, "same"],
      [alias, "same"],
    ]),
  );

  assert.notEqual(sharedBuffers(renamed)[0], sharedBuffers(original)[0]);
  assert.notEqual(extended, original);
  assert.equal(sharedBuffers(extended)[0], sharedBuffers(original)[0]);
  assert.equal(extended.files.length, 1);
  assert.equal(extended.aliases.length, 2);
  assert.equal(sharedByteLength(extended), 4);
  assert.equal(openSharedFiles(extended).readFile(alias), "same");
});

it("does not reuse a snapshot after a symlink points to another physical file", (test) => {
  const write = fixture(test);
  const first = write("first.ts", "same");
  const second = write("second.ts", "same");
  const alias = path.join(path.dirname(first), "alias.ts");
  fs.symlinkSync(first, alias);
  const registry = new SourceRegistry();
  const plan = known([[alias, "same"]]);
  const original = registry.get(plan);
  fs.unlinkSync(alias);
  fs.symlinkSync(second, alias);
  const changed = registry.get(plan);

  assert.notEqual(sharedBuffers(changed)[0], sharedBuffers(original)[0]);
  assert.notEqual(changed.digest, original.digest);
  assert.notDeepEqual(changed.aliases, original.aliases);
  assert.equal(openSharedFiles(changed).readFile(alias), "same");
});

it("evicts the least recently used snapshot without invalidating issued buffers", (test) => {
  const write = fixture(test);
  const a = known([[write("a.ts", "aaaa"), "aaaa"]]);
  const b = known([[write("b.ts", "bbbb"), "bbbb"]]);
  const c = known([[write("c.ts", "cccc"), "cccc"]]);
  const registry = new SourceRegistry(8);
  const first = registry.get(a);
  const second = registry.get(b);
  assert.equal(registry.get(a), first);
  registry.get(c);
  assert.equal(registry.get(a), first);
  const restored = registry.get(b);

  assert.notEqual(sharedBuffers(restored)[0], sharedBuffers(second)[0]);
  assert.equal(openSharedFiles(second).readFile(b.files[0]!), "bbbb");

  assert.deepEqual(registry.stats, {
    hits: 2,
    misses: 4,
    bytes: 8,
    count: 2,
  });
});

it("does not retain snapshots larger than the configured byte budget", (test) => {
  const write = fixture(test);
  const plan = known([[write("index.ts", "four"), "four"]]);
  const registry = new SourceRegistry(3);

  assert.notEqual(
    sharedBuffers(registry.get(plan))[0],
    sharedBuffers(registry.get(plan))[0],
  );

  assert.deepEqual(registry.stats, {
    hits: 0,
    misses: 2,
    bytes: 0,
    count: 0,
  });
});

it("clears retained snapshots while issued buffers remain readable", (test) => {
  const write = fixture(test);
  const file = write("index.ts", "retained");
  const plan = known([[file, "retained"]]);
  const registry = new SourceRegistry();
  const issued = registry.get(plan);
  assert.equal(registry.get(plan), issued);
  registry.clear();

  assert.deepEqual(registry.stats, {
    hits: 1,
    misses: 1,
    bytes: 0,
    count: 0,
  });

  assert.equal(openSharedFiles(issued).readFile(file), "retained");
  const captured = registry.get(plan);
  assert.notEqual(sharedBuffers(captured)[0], sharedBuffers(issued)[0]);
  assert.equal(openSharedFiles(captured).readFile(file), "retained");
  assert.equal(registry.stats.misses, 2);
});
