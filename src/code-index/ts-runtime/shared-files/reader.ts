import { fileKey } from "../file-key.ts";
import { sharedEntries } from "./metadata.ts";
import type {
  SharedFileEntry,
  SharedFiles,
  SharedFileReader,
} from "./types.ts";

export function sourceBytes(
  snapshot: SharedFiles,
  entry: SharedFileEntry,
): Buffer {
  const bytes = snapshot.blocks?.[entry[4] ?? 0] ?? snapshot.bytes;

  if (!bytes) throw new Error(`Missing shared source block: ${entry[0]}`);

  return Buffer.from(
    bytes,
    entry[1],
    entry[2],
  );
}

/** Декодирует только запрошенный файл и не удерживает копии всех строк в потоке. */
export function openSharedFiles(snapshot: SharedFiles): SharedFileReader {
  const files = sharedEntries(snapshot);

  return {
    readFile(file) {
      const entry = files.get(fileKey(file));

      if (!entry) return undefined;

      return sourceBytes(snapshot, entry).toString("utf8");
    },
    has: (file) => files.has(fileKey(file)),
  };
}
