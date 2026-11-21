import { fileKey } from "../file-key.ts";
import { sharedEntries, snapshotMetadata } from "./metadata.ts";
import type { SharedFileEntry, SharedFiles } from "./types.ts";

/** Сужает передаваемый корпус, сохраняя физические области выбранных файлов. */
export function subsetSharedFiles(
  snapshot: SharedFiles,
  paths: readonly string[],
): SharedFiles {
  const entries = sharedEntries(snapshot);
  const requested = new Set(paths.map(fileKey));
  const targets = new Set<string>();
  const aliases: (readonly [string, string])[] = [];

  for (const alias of requested) {
    const entry = entries.get(alias);

    if (!entry) continue;

    targets.add(entry[0]);
    aliases.push([alias, entry[0]]);
  }

  if (
    targets.size === snapshot.files.length &&
    requested.size === snapshot.aliases.length &&
    snapshot.aliases.every(([alias]) => requested.has(alias))
  )
    return snapshot;

  const selected = snapshot.files.filter(([file]) => targets.has(file));

  if (!snapshot.blocks)
    return Object.freeze({
      ...snapshotMetadata(selected, aliases),
      bytes: snapshot.bytes,
    });

  const sourceBlocks = snapshot.blocks;
  const indices = new Map<SharedArrayBuffer, number>();
  const blocks: SharedArrayBuffer[] = [];

  const files: SharedFileEntry[] = selected.map((entry) => {
    const block = sourceBlocks[entry[4] ?? 0];

    if (!block) throw new Error(`Missing shared source block: ${entry[0]}`);

    let index = indices.get(block);

    if (index === undefined) {
      index = blocks.length;
      indices.set(block, index);
      blocks.push(block);
    }

    return Object.freeze([entry[0], entry[1], entry[2], entry[3], index]);
  });

  return Object.freeze({
    ...snapshotMetadata(files, aliases),
    blocks: Object.freeze(blocks),
  });
}
