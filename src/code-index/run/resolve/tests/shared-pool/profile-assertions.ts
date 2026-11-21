import assert from "node:assert/strict";
import fs from "node:fs";
import type { createSharedFiles } from "../../../../ts-runtime/shared-files.ts";
import type { ResolveProfile } from "../../profile.ts";

export function assertThreadSources(
  profile: ResolveProfile,
  paths: string[],
  shared: ReturnType<typeof createSharedFiles>,
  lines: string[],
  count: number,
): void {
  assert.equal(
    new Set(profile.workers.map((worker) => worker.threadId)).size,
    count,
  );

  for (const worker of profile.workers) {
    assert.equal(worker.pid, process.pid);
    assert.ok(Number.isInteger(worker.threadId));
    assert.ok(worker.threadId! > 0);
  }

  const expectedBytes = [...new Set(paths)].reduce(
    (total, file) => total + fs.readFileSync(file).byteLength,
    0,
  );

  assert.equal(profile.sharedFileCount, new Set(paths).size);
  assert.equal(profile.sharedSourceBytes, expectedBytes);
  assert.equal(profile.sharedSourceBytes, shared.bytes.byteLength);
  assert.equal(profile.sharedSourceDigest, shared.digest);
  assert.equal(lines[0]!.includes('"sharedFiles"'), false);
  assert.equal(lines[0]!.includes('"bytes"'), false);
}
