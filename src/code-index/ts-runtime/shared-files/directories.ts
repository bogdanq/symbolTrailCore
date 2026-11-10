import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { missingPath } from "../file-errors.ts";

type FileSystemEntries = { files: string[]; directories: string[] };

type MatchFiles = (
  directory: string,
  extensions: readonly string[] | undefined,
  exclude: readonly string[] | undefined,
  include: readonly string[] | undefined,
  caseSensitive: boolean,
  currentDirectory: string,
  depth: number | undefined,
  entries: (directory: string) => FileSystemEntries,
  realpath: (file: string) => string,
) => string[];

export function typescriptMatcher(): MatchFiles {
  // Установленный TS экспортирует matchFiles в JS, но не в публичном d.ts.
  const matcher: unknown = Reflect.get(ts, "matchFiles");

  if (typeof matcher !== "function")
    throw new Error("TypeScript runtime does not expose matchFiles");

  return matcher as MatchFiles;
}

export function directoryEntries(
  directory: string,
  captured: FileSystemEntries | undefined,
): FileSystemEntries {
  const files = new Set(captured?.files);
  const directories = new Set(captured?.directories);
  let live: fs.Dirent[];

  try {
    live = fs.readdirSync(directory || ".", { withFileTypes: true });
  }

  catch (error) {
    if (!missingPath(error)) throw error;

    return { files: [...files], directories: [...directories] };
  }

  for (const entry of live) {
    let status: fs.Dirent | fs.Stats = entry;

    if (entry.isSymbolicLink()) {
      try {
        status = fs.statSync(path.join(directory, entry.name));
      }

      catch (error) {
        if (missingPath(error)) continue;

        throw error;
      }
    }

    if (status.isFile() && !directories.has(entry.name)) files.add(entry.name);

    else if (status.isDirectory() && !files.has(entry.name))
      directories.add(entry.name);
  }

  return { files: [...files].sort(), directories: [...directories].sort() };
}

export function capturedDirectories(files: Iterable<string>) {
  const directories = new Map<
    string,
    { files: Set<string>; directories: Set<string> }
  >();

  for (const file of files) {
    let directory = path.dirname(file);
    let entries = directories.get(directory);

    if (!entries) {
      entries = { files: new Set(), directories: new Set() };
      directories.set(directory, entries);
    }

    entries.files.add(path.basename(file));

    while (true) {
      const parent = path.dirname(directory);

      if (parent === directory) break;

      const existing = directories.get(parent);

      if (existing) {
        existing.directories.add(path.basename(directory));

        break;
      }

      directories.set(parent, {
        files: new Set(),
        directories: new Set([path.basename(directory)]),
      });

      directory = parent;
    }
  }

  return new Map(
    [...directories].map(([directory, entries]) => [
      directory,
      {
        files: [...entries.files],
        directories: [...entries.directories],
      },
    ]),
  );
}
