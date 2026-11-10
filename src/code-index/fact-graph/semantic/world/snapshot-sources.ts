import path from "node:path";
import { fileKey } from "../../../ts-runtime/file-key.ts";
import type { FileSystem } from "../../../ts-runtime/fs.ts";
import type { RootSnapshot } from "../../../file-graph/repo/repo-index.ts";

export function snapshotSources(
  snapshots: readonly RootSnapshot[],
  sources?: FileSystem,
) {
  const missing = new Set(
    snapshots.flatMap((snapshot) =>
      Object.entries(snapshot.configuration ?? {})
        .filter(([file, stamp]) => stamp === null && path.isAbsolute(file))
        .map(([file]) => fileKey(file)),
    ),
  );

  const fs: FileSystem | undefined =
    sources || missing.size > 0
      ? {
          ...sources,
          fileExists: (file: string) =>
            missing.has(fileKey(file)) ? false : sources?.fileExists?.(file),
          readFile: (file: string) =>
            missing.has(fileKey(file)) ? null : sources?.readFile?.(file),
        }
      : undefined;

  return { fs, missing };
}
