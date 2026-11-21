import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { fileKey } from "../file-key.ts";
import {
  createSharedFiles,
  createSharedFileBlocks,
  openSharedFiles,
  openSharedFileSystem,
  sharedBuffers,
  sharedByteLength,
  subsetSharedFiles,
} from "../shared-files.ts";
import { fixture } from "./shared-files-fixture.ts";

it("reads block snapshots with the same digest, aliases and TypeScript decoding as monolithic snapshots", (test) => {
  const root = fixture(test);
  const file = path.join(root, "source.ts");
  const alias = path.join(root, "alias.ts");
  const text = "export const имя = 1;\r\n";
  fs.writeFileSync(file, `\ufeff${text}`);
  fs.symlinkSync(file, alias);
  const monolithic = createSharedFiles([file, alias]);

  const snapshot = createSharedFileBlocks(
    [
      {
        path: monolithic.files[0]![0],
        hash: monolithic.files[0]![3],
        bytes: monolithic.bytes,
      },
    ],
    monolithic.aliases,
  );

  assert.equal(snapshot.digest, monolithic.digest);
  assert.equal(sharedByteLength(snapshot), monolithic.bytes.byteLength);
  assert.equal(openSharedFileSystem(snapshot).readFile?.(alias), text);

  assert.equal(
    openSharedFileSystem(snapshot).readFileVersion?.(alias),
    monolithic.files[0]![3],
  );

  assert.equal(
    openSharedFileSystem(snapshot).readFileVersion?.(
      path.join(root, "missing.ts"),
    ),
    undefined,
  );

  assert.equal(
    openSharedFiles(snapshot).readFile(alias),
    openSharedFiles(monolithic).readFile(file),
  );
});

it("subsets block and monolithic snapshots without copying selected source bytes", (test) => {
  const root = fixture(test);
  const first = path.join(root, "first.ts");
  const second = path.join(root, "second.ts");
  const alias = path.join(root, "alias.ts");
  fs.writeFileSync(first, "first");
  fs.writeFileSync(second, "second");
  fs.symlinkSync(second, alias);
  const monolithic = createSharedFiles([first, second, alias]);
  const firstSource = createSharedFiles([first]);
  const secondSource = createSharedFiles([second]);

  const blocks = createSharedFileBlocks(
    [
      {
        path: firstSource.files[0]![0],
        hash: firstSource.files[0]![3],
        bytes: firstSource.bytes,
      },
      {
        path: secondSource.files[0]![0],
        hash: secondSource.files[0]![3],
        bytes: secondSource.bytes,
      },
    ],
    monolithic.aliases,
  );

  for (const snapshot of [monolithic, blocks]) {
    const selected = subsetSharedFiles(snapshot, [alias, "missing.ts"]);

    assert.deepEqual(selected.aliases, [
      [fileKey(alias), secondSource.files[0]![0]],
    ]);

    assert.equal(selected.files.length, 1);
    assert.equal(openSharedFiles(selected).readFile(first), undefined);

    assert.equal(
      openSharedFiles(selected).readFile(secondSource.files[0]![0]),
      "second",
    );

    assert.equal(openSharedFiles(selected).readFile(alias), "second");

    assert.equal(
      openSharedFileSystem(selected).realpath?.(alias),
      secondSource.files[0]![0],
    );

    assert.equal(
      sharedBuffers(selected)[0],
      snapshot.blocks ? secondSource.bytes : monolithic.bytes,
    );
  }

  const selected = subsetSharedFiles(blocks, [alias]);
  assert.equal(sharedByteLength(selected), 6);
  assert.equal(selected.files[0]![4], 0);
  assert.equal(selected.digest, createSharedFiles([alias]).digest);
});
