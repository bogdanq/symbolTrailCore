import { createHash } from "node:crypto";
import {
  SHARED_FILES_VERSION,
  type SharedFiles,
  type SharedFileEntry,
  type SharedFileMetadata,
} from "./types.ts";

export function snapshotMetadata(
  files: readonly SharedFileEntry[],
  aliases: readonly (readonly [string, string])[],
): SharedFileMetadata {
  const digest = createHash("sha256");
  digest.update(`shared-files:${SHARED_FILES_VERSION}\n`);

  for (const [file, , length, hash] of files)
    digest.update(JSON.stringify([file, length, hash]));

  const orderedAliases = [...aliases].sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );

  digest.update(JSON.stringify(orderedAliases));

  return {
    version: SHARED_FILES_VERSION,
    digest: digest.digest("hex"),
    files: Object.freeze(files),
    aliases: Object.freeze(orderedAliases.map((entry) => Object.freeze(entry))),
  };
}

export function sharedEntries(
  snapshot: SharedFiles,
): Map<string, SharedFileEntry> {
  if (snapshot.version !== SHARED_FILES_VERSION)
    throw new Error(`Unsupported shared source version: ${snapshot.version}`);

  const files = new Map(snapshot.files.map((entry) => [entry[0], entry]));

  for (const [alias, target] of snapshot.aliases) {
    const file = files.get(target);

    if (!file) throw new Error(`Missing shared source alias target: ${target}`);

    files.set(alias, file);
  }

  return files;
}
