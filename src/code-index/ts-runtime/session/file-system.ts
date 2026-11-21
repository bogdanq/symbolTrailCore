import ts from "typescript";
import type { FileSystem } from "../fs.ts";

export function createFileSystem(
  delegated: FileSystem = {},
  cwd: string,
): ts.System {
  return {
    ...ts.sys,
    getCurrentDirectory: () => cwd,
    fileExists: (file) =>
      delegated.fileExists?.(file) ?? ts.sys.fileExists(file),
    directoryExists: (file) =>
      delegated.directoryExists?.(file) ?? ts.sys.directoryExists(file),
    realpath: (file) =>
      delegated.realpath?.(file) ?? ts.sys.realpath?.(file) ?? file,
    readFile(file) {
      const value = delegated.readFile?.(file);

      return value === null ? undefined : (value ?? ts.sys.readFile(file));
    },
    readDirectory(directory, extensions, exclude, include, depth) {
      return (
        delegated.readDirectory?.(
          directory,
          extensions,
          exclude,
          include,
          depth,
        ) ??
        ts.sys.readDirectory(
          directory,
          extensions,
          exclude,
          include,
          depth,
        )
      );
    },
  };
}
