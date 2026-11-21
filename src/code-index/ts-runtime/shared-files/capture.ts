import { createHash } from "node:crypto";
import fs from "node:fs";
import { fileKey } from "../file-key.ts";
import { snapshotMetadata } from "./metadata.ts";
import type {
  SharedFileEntry,
  SharedMonolithicFiles,
  SharedSourceCapture,
  SharedSourceReader,
} from "./types.ts";

const MAX_SHARED_BYTES = 0xffff_ffff;

/** Фиксирует байты и их версию одним чтением, обнаруживая изменение во время захвата. */
export function readSharedSource(file: string): SharedSourceCapture {
  const identity = fileKey(fs.realpathSync.native(file));
  const before = fs.statSync(identity, { bigint: true });
  const bytes = fs.readFileSync(identity);
  const after = fs.statSync(identity, { bigint: true });

  if (
    before.dev !== after.dev ||
    before.ino !== after.ino ||
    before.size !== after.size ||
    before.mtimeNs !== after.mtimeNs ||
    before.ctimeNs !== after.ctimeNs ||
    after.size !== BigInt(bytes.length) ||
    fileKey(fs.realpathSync.native(file)) !== identity
  )
    throw new Error(`Source changed while preparing shared files: ${file}`);

  return {
    path: identity,
    hash: createHash("sha256").update(bytes).digest("hex"),
    bytes,
  };
}

/** Читает каждый физический путь один раз; ошибки чтения не означают отсутствие в кэше. */
export function createSharedFiles(
  paths: readonly string[],
  reader?: SharedSourceReader,
): SharedMonolithicFiles {
  const aliases = new Map<string, string>();
  const sizes = new Map<string, number>();
  const captures = new Map<string, SharedSourceCapture>();
  let total = 0;

  for (const file of paths) {
    const alias = fileKey(file);

    if (aliases.has(alias)) continue;

    const captured = reader?.(file);
    const identity = fileKey(captured?.path ?? fs.realpathSync.native(file));
    aliases.set(alias, identity);

    if (sizes.has(identity)) continue;

    const size = captured?.bytes.byteLength ?? fs.statSync(identity).size;

    if (captured) captures.set(identity, captured);

    if (
      !Number.isSafeInteger(size) ||
      size < 0 ||
      size > MAX_SHARED_BYTES - total
    )
      throw new RangeError("Shared source snapshot exceeds the byte limit");

    sizes.set(identity, size);
    total += size;
  }

  const bytes = new SharedArrayBuffer(total);
  const target = new Uint8Array(bytes);
  const files: SharedFileEntry[] = [];
  let offset = 0;

  for (const [file, length] of [...sizes].sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  )) {
    const captured = captures.get(file);
    const content = captured?.bytes ?? fs.readFileSync(file);

    if (content.length !== length)
      throw new Error(`Source changed while preparing shared files: ${file}`);

    target.set(content, offset);

    const hash =
      captured?.hash ?? createHash("sha256").update(content).digest("hex");

    files.push(Object.freeze([file, offset, length, hash]));
    offset += length;
  }

  return Object.freeze({
    ...snapshotMetadata(files, [...aliases]),
    bytes,
  });
}
