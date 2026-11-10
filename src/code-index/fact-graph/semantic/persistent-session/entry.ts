import { API, type Snapshot } from "../../../ts-runtime/sync.ts";
import type { FileSystem } from "../../../ts-runtime/fs.ts";
import { BoundedSourceCache } from "../../../ts-runtime/session/source-cache.ts";

export type TscProjectScope = {
  key: string;
  cwd: string;
  configFile?: string;
  openFiles: readonly string[];
};

export type SessionStatistics = {
  apisCreated: number;
  apisReused: number;
  astCreated: number;
  astReused: number;
  programsCreated: number;
  programsReused: number;
  invalidations: number;
  retainedApis: number;
};

export type Entry = {
  api: API;
  delegate?: FileSystem;
  snapshot?: Snapshot;
  version?: string;
  active: boolean;
};

export function createSessionEntry(
  root: string,
  fs: FileSystem | undefined,
  configFile: string | undefined,
  trackDependencies: boolean,
  sourceCache: BoundedSourceCache,
): Entry {
  const delegate = { current: fs };

  const forwarded: FileSystem = {
    fileExists: (file) => delegate.current?.fileExists?.(file),
    directoryExists: (file) => delegate.current?.directoryExists?.(file),
    readFile: (file) => delegate.current?.readFile?.(file),
    readFileVersion: (file) => delegate.current?.readFileVersion?.(file),
    readDirectory: (directory, extensions, exclude, include, depth) =>
      delegate.current?.readDirectory?.(
        directory,
        extensions,
        exclude,
        include,
        depth,
      ),
    realpath: (file) => delegate.current?.realpath?.(file),
  };

  return {
    api: new API({
      cwd: root,
      configFile,
      fs: forwarded,
      trackDependencies: trackDependencies,
      sourceCache: sourceCache,
    }),
    get delegate() {
      return delegate.current;
    },
    set delegate(next) {
      delegate.current = next;
    },
    active: false,
  };
}
