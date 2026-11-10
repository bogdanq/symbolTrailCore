import * as fs from "node:fs";
import { missingPath } from "../../../ts-runtime/file-errors.ts";
import * as path from "node:path";
import type { FileSystem } from "../../../ts-runtime/fs.ts";
import type { SourceModule } from "../../../file-graph/repo/source-modules.ts";
import type { createVirtualPackageResolver } from "./virtual-packages.ts";

export function stat(file: string): fs.Stats | undefined {
  try {
    return fs.statSync(file);
  }

  catch (error) {
    if (missingPath(error)) return undefined;

    throw error;
  }
}

/** Статусы и промахи переиспользуются только внутри FS одного снимка. */
function memoFileStatus(
  read: NonNullable<FileSystem["fileExists"]>,
): NonNullable<FileSystem["fileExists"]> {
  const statuses = new Map<string, boolean | undefined>();

  return (absolutePath) => {
    if (statuses.has(absolutePath)) return statuses.get(absolutePath);

    const status = read(absolutePath);
    statuses.set(absolutePath, status);

    return status;
  };
}

export function indexedDirectories(
  aliases: ReadonlyMap<string, SourceModule | null>,
): Set<string> {
  const directories = new Set<string>();

  for (const module of new Set(aliases.values())) {
    if (!module) continue;

    directories.add(module.root);

    for (const file of module.files) {
      let directory = path.dirname(file);

      while (directory !== module.root) {
        const parent = path.dirname(directory);

        if (parent === directory) break;

        directories.add(directory);
        directory = parent;
      }
    }
  }

  return directories;
}

export function packageStatuses(
  resolveVirtual: ReturnType<typeof createVirtualPackageResolver>,
  sources: FileSystem | undefined,
  directories: ReadonlySet<string> | undefined,
  fileExists: (file: string) => boolean,
  directoryExists: (file: string) => boolean,
): Pick<FileSystem, "fileExists" | "directoryExists"> {
  return {
    fileExists: memoFileStatus((absolutePath) => {
      const source = sources?.fileExists?.(absolutePath);

      if (source !== undefined) return source;

      const target = resolveVirtual(absolutePath);

      if (target?.manifest) return true;

      if (target?.missing) return false;

      return target?.path == null ? undefined : fileExists(target.path);
    }),

    directoryExists: memoFileStatus((absolutePath) => {
      const source = sources?.directoryExists?.(absolutePath);

      if (source !== undefined) return source;

      if (directories?.has(absolutePath)) return true;

      const target = resolveVirtual(absolutePath, true);

      if (target?.missing) return false;

      if (target?.path != null) return directoryExists(target.path);

      return target?.directory;
    }),
  };
}
