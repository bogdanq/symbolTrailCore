/** Разобранные снимки используют общий механизм рёбер и единый набор целей resolve. */
import type { ExportDraft } from "../../lang/javascript/export-draft.ts";
import type { LanguagePack } from "../../lang/types.ts";
import type { RawImport } from "../types.ts";
import { createExportContext } from "../fill-exports.ts";
import type { ParsedFile } from "../../lang/parsed-file.ts";
import { wireFileGraph, type WireSnapshot } from "../wire.ts";
import { sourceModulesOf } from "./source-modules.ts";
import {
  createSnapshotResolver,
  type SnapshotResolution,
} from "./across-resolver.ts";
import { snapshotFiles } from "./snapshot-files.ts";
import type { RootSnapshot } from "./model.ts";

function snapshotResolvers(
  snapshot: RootSnapshot,
  resolveHit: ReturnType<typeof createSnapshotResolver>,
): Pick<WireSnapshot, "resolve" | "resolveExports"> {
  return {
    resolve: (directory, source, file) => {
      const resolved = resolveHit(
        directory,
        source,
        file,
      );

      if (!resolved) return null;

      return {
        id: resolved.id,
        ...(resolved.repo !== snapshot.name ? { repo: resolved.repo } : {}),
      };
    },
    resolveExports: (directory, source, file) => {
      const resolved = resolveHit(
        directory,
        source,
        file,
      );

      return resolved?.repo === snapshot.name ? resolved.id : null;
    },
  };
}

function wireInput(
  snapshot: RootSnapshot,
  pack: LanguagePack,
  parsed: ReadonlyMap<string, ParsedFile>,
  resolution: SnapshotResolution,
): WireSnapshot {
  const drafts = new Map<string, ExportDraft>();
  const importsByAbs = new Map<string, RawImport[]>();

  for (const node of Object.values(snapshot.fileMap)) {
    const row = parsed.get(node.id);

    if (!row) continue;

    drafts.set(node.id, row.draft);
    importsByAbs.set(node.absPath, row.imports);
  }

  const exports = createExportContext(drafts);

  return {
    context: (snapshot.context ??= {}),
    name: snapshot.name,
    fileMap: snapshot.fileMap,
    extractImports: (file) => importsByAbs.get(file) ?? [],
    fillExports: (map, file, resolve) =>
      pack.fillExports(
        map,
        file,
        resolve,
        exports,
      ),
    ...snapshotResolvers(snapshot, createSnapshotResolver(pack, resolution)),
  };
}

export function wireSnapshots(
  snapshots: RootSnapshot[],
  packs: LanguagePack[],
  parsedByName: Record<string, Map<string, ParsedFile>>,
): void {
  const resolution: SnapshotResolution = {
    snapshots,
    files: snapshotFiles(snapshots),
    modules: sourceModulesOf(snapshots),
  };

  const inputs = snapshots.flatMap((snapshot, index) => {
    const pack = packs[index];

    if (!pack) return [];

    return [
      wireInput(
        snapshot,
        pack,
        parsedByName[snapshot.name] ?? new Map(),
        resolution,
      ),
    ];
  });

  wireFileGraph(inputs);
}
