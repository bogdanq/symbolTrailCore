/** Межрепозиторные рёбра; выбор кандидатов и владение путями отделены от записи графа. */
import * as path from "node:path";
import type { LanguagePack } from "../../lang/types.ts";
import type { Node, RawImport } from "../types.ts";
import { addIncomingEdge, addOutgoingEdge } from "../edges/add.ts";
import { EdgeIndexes } from "../edges/indexes.ts";
import { bindResolvedImports, type ResolvedImport } from "../import-targets.ts";
import { sourceModulesOf } from "./source-modules.ts";
import { snapshotFiles } from "./snapshot-files.ts";
import {
  createSnapshotResolver,
  type SnapshotResolution,
} from "./across-resolver.ts";
import type { RootSnapshot } from "./model.ts";

export { wrapExtraResolve } from "./prefix-resolver.ts";
export { resolveAcross } from "./across-resolver.ts";
export { snapshotFiles, type ResolvedFile } from "./snapshot-files.ts";
export { foldRepoOut } from "./repo-edges.ts";

function connectImport(
  node: Node,
  raw: RawImport,
  resolved: { id: string; repo: string },
  snapshot: RootSnapshot,
  byName: ReadonlyMap<string, RootSnapshot>,
  indexes: EdgeIndexes,
): void {
  addOutgoingEdge(
    node,
    { ...raw, file: resolved.id, repo: resolved.repo },
    indexes,
  );

  const target = byName.get(resolved.repo)?.fileMap[resolved.id];

  if (!target) return;

  addIncomingEdge(
    target,
    { ...raw, file: node.id, repo: snapshot.name },
    indexes,
  );
}

function connectSnapshot(
  snapshot: RootSnapshot,
  resolveImport: ReturnType<typeof createSnapshotResolver>,
  imports: Record<string, RawImport[]>,
  byName: ReadonlyMap<string, RootSnapshot>,
  indexes: EdgeIndexes,
): void {
  const targets = new Map<string, Map<string, ResolvedImport | null>>();
  bindResolvedImports(snapshot.fileMap, targets);

  for (const node of Object.values(snapshot.fileMap)) {
    const sources = new Map<string, ResolvedImport | null>();
    const importerDir = path.dirname(node.absPath);
    targets.set(node.id, sources);

    for (const raw of imports[node.id] ?? []) {
      const resolved = resolveImport(
        importerDir,
        raw.source,
        node.absPath,
      );

      sources.set(
        raw.source,
        resolved
          ? {
              to: resolved.id,
              ...(resolved.repo !== snapshot.name
                ? { repo: resolved.repo }
                : {}),
            }
          : null,
      );

      if (!resolved || resolved.repo === snapshot.name) continue;

      connectImport(
        node,
        raw,
        resolved,
        snapshot,
        byName,
        indexes,
      );
    }
  }
}

/** Локальные out уже стоят; здесь дополняются только связи между снимками. */
export function addCrossRepoEdges(
  snapshots: RootSnapshot[],
  packs: LanguagePack[],
  importsByRepo: Record<string, Record<string, RawImport[]>>,
): void {
  const byName = new Map<string, RootSnapshot>();
  const indexes = new EdgeIndexes();

  const resolution: SnapshotResolution = {
    snapshots,
    files: snapshotFiles(snapshots),
    modules: sourceModulesOf(snapshots),
  };

  for (const snapshot of snapshots) {
    if (!byName.has(snapshot.name)) byName.set(snapshot.name, snapshot);
  }

  snapshots.forEach((snapshot, index) => {
    const pack = packs[index];

    if (!pack) return;

    connectSnapshot(
      snapshot,
      createSnapshotResolver(pack, resolution),
      importsByRepo[snapshot.name] ?? {},
      byName,
      indexes,
    );
  });
}
