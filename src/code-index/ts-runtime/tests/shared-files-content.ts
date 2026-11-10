import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import ts from "typescript";
import {
  createSharedFiles,
  openSharedFiles,
  openSharedFileSystem,
} from "../shared-files.ts";
import { fixture } from "./shared-files-fixture.ts";

it("keeps exact UTF8, empty files and source versions after the disk changes", (test) => {
  const root = fixture(test);
  const textFile = path.join(root, "source.ts");
  const emptyFile = path.join(root, "empty.ts");
  const text = "\ufeffexport const имя = 'текст 🦉';\r\n\0";
  fs.writeFileSync(textFile, text);
  fs.writeFileSync(emptyFile, "");
  const snapshot = createSharedFiles([textFile, emptyFile]);
  const reader = openSharedFiles(snapshot);
  fs.writeFileSync(textFile, "changed");
  fs.unlinkSync(emptyFile);

  assert.equal(reader.readFile(textFile), text);
  assert.equal(reader.readFile(emptyFile), "");
  assert.equal(reader.has(emptyFile), true);
  assert.equal(reader.readFile(path.join(root, "missing.ts")), undefined);
  assert.equal(reader.has(path.join(root, "missing.ts")), false);
  assert.equal(snapshot.bytes.byteLength, Buffer.byteLength(text));
});

it("matches TypeScript BOM decoding without mutating the shared source bytes", (test) => {
  const root = fixture(test);
  const text = "export const имя = 'текст 🦉';\r\n";
  const utf16le = Buffer.from(text, "utf16le");

  const encodings = new Map([
    ["utf8", Buffer.from(text)],
    ["utf8-bom", Buffer.from(`\ufeff${text}`)],
    ["utf16le", Buffer.concat([Buffer.from([0xff, 0xfe]), utf16le])],
    [
      "utf16be",
      Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(utf16le).swap16()]),
    ],
  ]);

  for (const [encoding, bytes] of encodings) {
    const file = path.join(root, `${encoding}.ts`);
    fs.writeFileSync(file, bytes);
    const snapshot = createSharedFiles([file]);
    const system = openSharedFileSystem(snapshot);
    const expected = ts.sys.readFile(file);
    assert.equal(expected, text);
    assert.equal(system.readFile?.(file), expected);
    assert.equal(system.readFile?.(file), expected);
    assert.deepEqual(Buffer.from(new Uint8Array(snapshot.bytes)), bytes);

    assert.equal(
      openSharedFiles(snapshot).readFile(file),
      bytes.toString("utf8"),
    );
  }
});

it("deduplicates canonical paths and aliases while retaining their snapshot lookup", (test) => {
  const root = fixture(test);
  const file = path.join(root, "source.ts");
  const alias = path.join(root, "alias.ts");
  fs.writeFileSync(file, "export const value = 1;");
  fs.symlinkSync(file, alias);
  const read = fs.readFileSync;
  let reads = 0;

  test.mock.method(
    fs,
    "readFileSync",
    (file: fs.PathOrFileDescriptor) => {
      reads += 1;

      return read(file);
    },
  );

  const snapshot = createSharedFiles([file, alias, file]);
  assert.equal(reads, 1);
  const aliasReordered = createSharedFiles([alias, file]);
  const canonicalOnly = createSharedFiles([file]);
  const reader = openSharedFiles(snapshot);
  fs.unlinkSync(alias);
  fs.writeFileSync(alias, "a different file");

  assert.equal(reads, 3);
  assert.equal(snapshot.files.length, 1);
  assert.equal(snapshot.digest, aliasReordered.digest);
  assert.notEqual(snapshot.digest, canonicalOnly.digest);
  assert.equal(reader.readFile(alias), "export const value = 1;");
  assert.equal(reader.readFile(file), reader.readFile(alias));
});
