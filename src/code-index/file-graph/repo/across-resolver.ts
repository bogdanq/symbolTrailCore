import * as path from "node:path";
import type { LanguagePack } from "../../lang/types.ts";
import { existingModule } from "../existing-module.ts";
import { memoizeResolve } from "../resolve.ts";
import type { RootSnapshot } from "./model.ts";
import { wrapExtraResolve } from "./prefix-resolver.ts";
import { sourceModulesOf } from "./source-modules.ts";
import { findResolved, type ResolvedFile } from "./snapshot-files.ts";

export type SnapshotResolution = {
  snapshots: RootSnapshot[];
  files: ReadonlyMap<string, ResolvedFile>;
  modules: ReturnType<typeof sourceModulesOf>;
};

type Importer = { dir: string; file?: string };

type ResolveOptions = {
  snapshots: RootSnapshot[];
  extraResolve: NonNullable<LanguagePack["extraResolve"]>;
  extensions: string[];
  indexFiles: string[];
  files?: ReadonlyMap<string, ResolvedFile>;
};

function resolveSnapshotImport(
  importer: Importer,
  source: string,
  options: ResolveOptions,
): ResolvedFile | null {
  const relative = source.startsWith(".") || source.startsWith("/");

  const candidates = relative
    ? [path.resolve(importer.dir, source)]
    : options.extraResolve(
        importer.dir,
        source,
        importer.file,
      );

  for (const base of candidates) {
    const abs = existingModule(
      base,
      options.extensions,
      options.indexFiles,
    );

    if (!abs) continue;

    const hit = options.files
      ? options.files.get(abs)
      : findResolved(abs, options.snapshots);

    if (hit) return hit;
  }

  return null;
}

export function createSnapshotResolver(
  pack: LanguagePack,
  context: SnapshotResolution,
): ReturnType<typeof memoizeResolve<ResolvedFile | null>> {
  const options: ResolveOptions = {
    snapshots: context.snapshots,
    extraResolve: wrapExtraResolve(
      pack,
      context.snapshots,
      context.modules,
    ),
    extensions: pack.extensions,
    indexFiles: pack.indexFiles,
    files: context.files,
  };

  return memoizeResolve((dir, source, file) =>
    resolveSnapshotImport(
      { dir, file },
      source,
      options,
    ),
  );
}

/** Позиционный вход сохранён для существующих потребителей. */
export function resolveAcross(
  importer: Importer & { repo: string },
  source: string,
  snapshots: RootSnapshot[],
  extraResolve: ResolveOptions["extraResolve"],
  extensions: string[],
  indexFiles: string[],
  files?: ReadonlyMap<string, ResolvedFile>,
): ResolvedFile | null {
  return resolveSnapshotImport(
    importer,
    source,
    {
      snapshots,
      extraResolve,
      extensions,
      indexFiles,
      files,
    },
  );
}
