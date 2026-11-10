import ts from "typescript";
import { fileKey } from "../file-key.ts";
import type { FileSystem } from "../fs.ts";
import { typescriptText } from "../source-text.ts";
import {
  capturedDirectories,
  directoryEntries,
  typescriptMatcher,
} from "./directories.ts";
import { sharedEntries } from "./metadata.ts";
import { sourceBytes } from "./reader.ts";
import type { SharedFiles } from "./types.ts";

/** Пути захваченного снимка остаются доступны TS даже после изменений обычного диска. */
export function openSharedFileSystem(snapshot: SharedFiles): FileSystem {
  const files = sharedEntries(snapshot);
  const realpaths = new Map(snapshot.files.map(([file]) => [file, file]));

  for (const [alias, target] of snapshot.aliases) realpaths.set(alias, target);

  const directories = capturedDirectories(realpaths.keys());
  const matchFiles = typescriptMatcher();

  return {
    readFileVersion: (file) => files.get(fileKey(file))?.[3],
    readFile(file) {
      const entry = files.get(fileKey(file));

      return entry ? typescriptText(sourceBytes(snapshot, entry)) : undefined;
    },
    fileExists: (file) => (files.has(fileKey(file)) ? true : undefined),
    directoryExists: (directory) =>
      directories.has(fileKey(directory)) ? true : undefined,
    readDirectory(directory, extensions, exclude, include, depth) {
      if (!directories.has(fileKey(directory))) return undefined;

      return matchFiles(
        directory,
        extensions,
        exclude,
        include,
        ts.sys.useCaseSensitiveFileNames,
        process.cwd(),
        depth,
        (current) =>
          directoryEntries(current, directories.get(fileKey(current))),
        (file) =>
          realpaths.get(fileKey(file)) ?? ts.sys.realpath?.(file) ?? file,
      );
    },
    realpath: (file) => realpaths.get(fileKey(file)),
  };
}
