/** Соседние снимки как виртуальные ссылки на пакеты для TSC. Диск и tsconfig не меняет. */
import type { FileSystem } from "../../ts-runtime/fs.ts";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import { sourceModulesOf } from "../../file-graph/repo/source-modules.ts";
import type { FactsMap } from "../model/types.ts";
import type { WriteSites } from "./write-sites.ts";
import { createPackageFileSystem } from "./world/package-fs.ts";
import { snapshotSources } from "./world/snapshot-sources.ts";
import { worldAliases, worldFiles } from "./world/catalog.ts";

export type TscWorld = {
  fs: FileSystem;
  physicalPath: (absolutePath: string) => string;
  files: Map<string, { repo: string; file: string }>;
  facts: Record<string, FactsMap>;
  writeSites?: WriteSites;
  persistentLayout?: string;
};

export function createTscWorld(
  snapshots: RootSnapshot[],
  facts: Record<string, FactsMap>,
  sources?: FileSystem,
  suppliedWriteSites?: WriteSites,
): TscWorld {
  const pinned = snapshotSources(snapshots, sources);
  const modules = sourceModulesOf(snapshots, pinned.fs);
  const aliases = worldAliases(snapshots, modules);

  const { files, writeSites } = worldFiles(
    snapshots,
    facts,
    sources,
    suppliedWriteSites,
  );

  return {
    ...createPackageFileSystem(aliases, pinned.fs),
    files,
    facts,
    writeSites,
    persistentLayout: JSON.stringify({
      roots: snapshots.map((snapshot) => ({
        name: snapshot.name,
        path: snapshot.path,
        pkg: snapshot.pkg,
        alias: snapshot.alias,
        sourceRoot: snapshot.sourceRoot,
        exposes: snapshot.exposes,
        federationName: snapshot.federationName,
      })),
      missing: [...pinned.missing].sort(),
    }),
  };
}
