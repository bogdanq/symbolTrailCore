/** Общий снимок файлов всего индекса создаётся до запуска семантических потоков. */
import path from "node:path";
import {
  createSharedFiles,
  type SharedFiles,
  type SharedSourcePlan,
} from "../../ts-runtime/shared-files.ts";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import { fileKey } from "../../ts-runtime/file-key.ts";
import { parsedFilesOf } from "../parse/cache.ts";
import type { SemanticContext } from "./protocol.ts";

function expectHash(
  hashes: Map<string, string>,
  file: string,
  hash: string,
): void {
  const key = fileKey(file);
  const normalized = hash.toLowerCase();
  const previous = hashes.get(key);

  if (previous !== undefined && previous !== normalized)
    throw new Error(`Source changed before the TS snapshot: ${key}`);

  hashes.set(key, normalized);
}

export function sharedSourcePlan(
  context: SemanticContext,
  snapshots: readonly RootSnapshot[] = context.snapshots,
): SharedSourcePlan {
  const files = new Set<string>();
  const expectedHashes = new Map<string, string>();

  for (const snapshot of snapshots) {
    const parsed = parsedFilesOf(snapshot.fileMap);

    for (const file of Object.values(snapshot.fileMap)) {
      files.add(file.absPath);
      const hash = parsed?.get(file.id)?.contentHash;

      if (hash)
        expectHash(
          expectedHashes,
          file.absPath,
          hash,
        );
    }

    for (const [file, stamp] of Object.entries(snapshot.configuration ?? {})) {
      if (path.isAbsolute(file) && stamp && /^[a-f0-9]{64}$/i.test(stamp)) {
        files.add(file);

        expectHash(
          expectedHashes,
          file,
          stamp,
        );
      }
    }
  }

  return { files: [...files], versions: [...expectedHashes] };
}

export function validateSharedSourcePlan(
  plan: SharedSourcePlan,
  sharedFiles: SharedFiles,
): void {
  const requested = new Set(plan.files.map(fileKey));
  const aliases = new Map(sharedFiles.aliases);

  const hashes = new Map(
    sharedFiles.files.map((entry) => [entry[0], entry[3]]),
  );

  if (requested.size !== aliases.size)
    throw new Error("Shared source snapshot has a different file set");

  for (const file of requested) {
    if (!aliases.has(file))
      throw new Error(`Missing shared source file: ${file}`);
  }

  for (const [file, expected] of plan.versions) {
    const alias = fileKey(file);
    const target = aliases.get(alias) ?? alias;

    if (expected.toLowerCase() !== hashes.get(target))
      throw new Error(`Source changed before the TS snapshot: ${alias}`);
  }
}

export function sharedContext(
  context: SemanticContext,
  snapshots: readonly RootSnapshot[] = context.snapshots,
): SemanticContext {
  if (context.sharedFiles) return context;

  const plan = sharedSourcePlan(context, snapshots);
  const sharedFiles = createSharedFiles(plan.files);
  validateSharedSourcePlan(plan, sharedFiles);

  return { ...context, sharedFiles };
}
