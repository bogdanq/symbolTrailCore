import { fileKey } from "../file-key.ts";
import { snapshotMetadata } from "./metadata.ts";
import type {
  SharedFileEntry,
  SharedFiles,
  SharedSourceBlock,
} from "./types.ts";

/** Создаёт представление поколения без копирования уже захваченных блоков файлов. */
export function createSharedFileBlocks(
  sources: readonly SharedSourceBlock[],
  aliases: readonly (readonly [string, string])[],
): SharedFiles {
  const ordered = [...sources].sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  );

  const blocks = ordered.map((source) => source.bytes);

  const files: SharedFileEntry[] = ordered.map((source, block) =>
    Object.freeze([
      fileKey(source.path),
      0,
      source.bytes.byteLength,
      source.hash,
      block,
    ]),
  );

  return Object.freeze({
    ...snapshotMetadata(files, aliases),
    blocks: Object.freeze(blocks),
  });
}

/** Физические области снимка нужны учёту памяти и не включают копии метаданных. */
export function sharedBuffers(
  snapshot: SharedFiles,
): readonly SharedArrayBuffer[] {
  return snapshot.blocks ?? [snapshot.bytes];
}

export function sharedByteLength(snapshot: SharedFiles): number {
  let bytes = 0;

  for (const block of new Set(sharedBuffers(snapshot)))
    bytes += block.byteLength;

  return bytes;
}
