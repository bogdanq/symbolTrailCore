import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import {
  openSharedFiles,
  sharedBuffers,
} from "../../ts-runtime/shared-files.ts";
import { fixture, hash, known } from "./sources-fixture.ts";
import { SourceRegistry } from "./sources.ts";

it("rejects incompatible expected hashes and propagates missing-file errors on a cache hit", (test) => {
  const write = fixture(test);
  const file = write("index.ts", "before");
  const registry = new SourceRegistry();

  assert.throws(
    () => registry.get(known([[file, "after!"]])),
    /Source changed before the TS snapshot/,
  );

  assert.equal(registry.stats.count, 0);
  const plan = known([[file, "before"]]);
  registry.get(plan);
  fs.unlinkSync(file);

  assert.throws(
    () => registry.get(plan),
    (error: unknown) =>
      error instanceof Error && "code" in error && error.code === "ENOENT",
  );
});

it("rejects conflicting versions for aliases of the same physical file", (test) => {
  const write = fixture(test);
  const file = write("index.ts", "before");
  const alias = path.join(path.dirname(file), "alias.ts");
  fs.symlinkSync(file, alias);
  const registry = new SourceRegistry();

  assert.throws(
    () =>
      registry.get(
        known([
          [file, "before"],
          [alias, "after!"],
        ]),
      ),
    /Conflicting shared source aliases/,
  );
});

it("rejects invalid byte budgets", () => {
  for (const bytes of [-1, NaN, Infinity, 0.5]) {
    assert.throws(() => new SourceRegistry(bytes), RangeError);
  }
});

it("reuses unchanged file blocks across generations and counts their physical bytes once", (test) => {
  const write = fixture(test);
  const first = write("first.ts", "aaaa");
  const second = write("second.ts", "bbbb");
  const registry = new SourceRegistry(12);

  const original = registry.get(
    known([
      [first, "aaaa"],
      [second, "bbbb"],
    ]),
  );

  const canonical = original.files[0]![0];
  const retained = registry.reuse(canonical, hash("aaaa"));
  assert.equal(retained?.bytes.buffer, sharedBuffers(original)[0]);
  assert.equal(registry.reuse(canonical, hash("missing")), undefined);

  write("second.ts", "cccc");

  const changed = registry.get(
    known([
      [first, "aaaa"],
      [second, "cccc"],
    ]),
  );

  assert.equal(sharedBuffers(original)[0], sharedBuffers(changed)[0]);
  assert.notEqual(sharedBuffers(original)[1], sharedBuffers(changed)[1]);
  assert.equal(registry.stats.bytes, 12);
  assert.equal(registry.stats.count, 2);
  assert.equal(openSharedFiles(original).readFile(second), "bbbb");
  assert.equal(openSharedFiles(changed).readFile(second), "cccc");

  write("first.ts", "dddd");

  const latest = registry.get(
    known([
      [first, "dddd"],
      [second, "cccc"],
    ]),
  );

  assert.equal(registry.stats.bytes, 12);
  assert.equal(registry.stats.count, 2);
  assert.equal(sharedBuffers(latest)[1], sharedBuffers(changed)[1]);
  assert.equal(openSharedFiles(original).readFile(first), "aaaa");
  assert.equal(openSharedFiles(latest).readFile(first), "dddd");

  assert.equal(
    registry.reuse(canonical, hash("aaaa"))?.bytes.buffer,
    sharedBuffers(changed)[0],
  );

  registry.clear();
  assert.equal(registry.reuse(canonical, hash("aaaa")), undefined);
});

it("reads and hashes an unknown source only once when creating a new generation", (test) => {
  const write = fixture(test);
  const file = write("index.ts", "captured once");
  const read = fs.readFileSync;
  let reads = 0;

  test.mock.method(
    fs,
    "readFileSync",
    (name: fs.PathOrFileDescriptor) => {
      reads += 1;

      return read(name);
    },
  );

  const registry = new SourceRegistry();
  const snapshot = registry.get({ files: [file], versions: [] });
  assert.equal(reads, 1);
  assert.equal(openSharedFiles(snapshot).readFile(file), "captured once");
});

it("adopts authoritative captured shared bytes without disk reads or another copy", (test) => {
  const write = fixture(test);
  const file = write("index.ts", "baseline");
  const bytes = new Uint8Array(new SharedArrayBuffer(8));
  bytes.set(Buffer.from("baseline"));
  fs.unlinkSync(file);

  test.mock.method(
    fs,
    "readFileSync",
    () => {
      throw new Error("An authoritative capture must not read the disk");
    },
  );

  const registry = new SourceRegistry();

  const snapshot = registry.get(known([[file, "baseline"]]), () => ({
    path: file,
    hash: hash("baseline"),
    bytes,
  }));

  assert.equal(sharedBuffers(snapshot)[0], bytes.buffer);
  assert.equal(openSharedFiles(snapshot).readFile(file), "baseline");

  assert.throws(
    () =>
      registry.get(known([[file, "different"]]), () => ({
        path: file,
        hash: hash("baseline"),
        bytes,
      })),
    /Source changed before the TS snapshot/,
  );
});
