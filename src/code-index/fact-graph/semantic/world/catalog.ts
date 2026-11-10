import type { RootSnapshot } from "../../../file-graph/repo/repo-index.ts";
import type { SourceModule } from "../../../file-graph/repo/source-modules.ts";
import type { FileSystem } from "../../../ts-runtime/fs.ts";
import type { FactsMap } from "../../model/types.ts";
import { normPath } from "../../resolution/paths.ts";
import { appendWriteSite, type WriteSites } from "../write-sites.ts";
import type { TscWorld } from "../world.ts";

export function worldAliases(
  snapshots: readonly RootSnapshot[],
  modules: ReadonlyMap<string, SourceModule>,
): Map<string, SourceModule | null> {
  const aliases = new Map<string, SourceModule | null>();
  const explicit = new Map<string, SourceModule>();

  for (const snapshot of snapshots) {
    const module = modules.get(snapshot.name);

    if (!module)
      throw new Error(`Missing source module for snapshot: ${snapshot.name}`);

    if (snapshot.alias) {
      explicit.set(snapshot.alias, module);

      continue;
    }

    for (const name of [snapshot.name, snapshot.pkg, module.federation?.name]) {
      if (!name) continue;

      const previous = aliases.get(name);

      aliases.set(
        name,
        previous === undefined || previous?.root === snapshot.path
          ? module
          : null,
      );
    }
  }

  for (const [name, module] of explicit) aliases.set(name, module);

  return aliases;
}

export function worldFiles(
  snapshots: readonly RootSnapshot[],
  facts: Record<string, FactsMap>,
  sources?: FileSystem,
  suppliedWriteSites?: WriteSites,
): Pick<TscWorld, "files" | "writeSites"> {
  const files: TscWorld["files"] = new Map();
  const writeSites: WriteSites = suppliedWriteSites ?? new Map();
  const rootLengths = new Map<string, number>();

  for (const snapshot of snapshots) {
    rootLengths.set(snapshot.name, snapshot.path.length);

    for (const node of Object.values(snapshot.fileMap)) {
      const absolutePath = normPath(
        sources?.realpath?.(node.absPath) ?? node.absPath,
      );

      const previous = files.get(absolutePath);

      const previousLength = previous
        ? (rootLengths.get(previous.repo) ?? -1)
        : -1;

      // Вложенный снимок владеет файлом независимо от порядка корней.
      if (previousLength >= snapshot.path.length) continue;

      files.set(absolutePath, { repo: snapshot.name, file: node.id });

      for (const fact of suppliedWriteSites
        ? []
        : (facts[snapshot.name]?.[node.id]?.facts ?? [])) {
        appendWriteSite(
          writeSites,
          absolutePath,
          fact,
        );
      }
    }
  }

  return { files, writeSites };
}
