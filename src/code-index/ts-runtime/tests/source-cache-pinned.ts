import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { API } from "../sync.ts";
import { BoundedSourceCache } from "../session/source-cache.ts";
import { createSharedFiles, openSharedFileSystem } from "../shared-files.ts";
import { fixture } from "./source-cache-fixture.ts";
import { inspect } from "./session-inspect.ts";

it("skips decoding cached pinned sources and still invalidates on a changed hash", (test) => {
  const { root, entry } = fixture(test);
  const provider = path.join(root, "first.ts");
  const configFile = path.join(root, "first.json");
  const paths = [entry, provider, configFile];
  let pinned = openSharedFileSystem(createSharedFiles(paths));
  const reads = new Map<string, number>();

  const delegated = {
    ...pinned,
    readFileVersion: (file: string) => pinned.readFileVersion?.(file),
    readFile: (file: string) => {
      reads.set(file, (reads.get(file) ?? 0) + 1);

      return pinned.readFile?.(file);
    },
  };

  const sourceCache = new BoundedSourceCache();

  const options = {
    cwd: root,
    configFile,
    fs: delegated,
    sourceCache,
  };

  const first = new API(options);
  const initial = inspect(first.updateSnapshot({ openFiles: [entry] }), entry);
  first.close();
  reads.clear();
  const second = new API(options);
  test.after(() => second.close());

  const reused = inspect(second.updateSnapshot({ openFiles: [entry] }), entry);
  assert.equal(reused.source, initial.source);
  assert.equal(reads.get(entry) ?? 0, 0);
  assert.equal(reads.get(provider) ?? 0, 0);
  assert.ok(second.dependencyReadCount > 0);

  const changed = "export function pick() { return { replacement: 2 }; }";

  fs.writeFileSync(
    provider,
    Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(changed, "utf16le")]),
  );

  pinned = openSharedFileSystem(createSharedFiles(paths));

  const updated = inspect(
    second.updateSnapshot({ openFiles: [entry], reuse: true }),
    entry,
  );

  assert.equal(updated.source, initial.source);
  assert.deepEqual(updated.properties, ["replacement"]);
  assert.equal(reads.get(entry) ?? 0, 0);
  assert.equal(reads.get(provider), 1);
  assert.equal(second.programCount, 2);
});
