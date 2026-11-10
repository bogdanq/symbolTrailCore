/** Общий обход file-map: out → зеркало in → fillExports. Resolve снаружи. */
import * as path from "path";
import { addImport, createImportedByEdges, EdgeIndexes } from "./edges";
import type { Node, RawImport, ResolveFn } from "./types.ts";
import { bindResolvedImports, type ResolvedImport } from "./import-targets.ts";

/** Цель resolve для исходящих рёбер. `repo` только при другом снимке. */
export type WireResolveHit = { id: string; repo?: string };

export type WireResolveFn = (
  importerDir: string,
  source: string,
  importerFile?: string,
) => WireResolveHit | null;

export type WireSnapshot = {
  /** Имя снимка; нужно для кросс-репо зеркала `in`. */
  name?: string;
  fileMap: Record<string, Node>;
  extractImports: (absPath: string) => RawImport[];
  fillExports: (
    fileMap: Record<string, Node>,
    fileId: string,
    resolve: ResolveFn,
  ) => unknown;
  /** Resolve для `out`: `{ id }` или `{ id, repo }` если другой снимок. */
  resolve: WireResolveFn;
  /** Resolve для fillExports: null, если hit в другом снимке. */
  resolveExports: ResolveFn;
};

/**
 * Пишет рёбра и витрину exports для набора снимков.
 * Порядок: out всех снимков → in всех → fillExports всех.
 */
export function wireFileGraph(snapshots: WireSnapshot[]): void {
  const indexes = new EdgeIndexes();
  const byName = new Map<string, WireSnapshot>();

  const inputs = snapshots.map((snapshot) => ({
    snapshot,
    nodes: Object.values(snapshot.fileMap),
  }));

  for (const snap of snapshots) {
    if (snap.name && !byName.has(snap.name)) byName.set(snap.name, snap);
  }

  for (const { snapshot: snap, nodes } of inputs) {
    const targets = new Map<string, Map<string, ResolvedImport | null>>();
    bindResolvedImports(snap.fileMap, targets);

    for (const node of nodes) {
      const importerDir = path.dirname(node.absPath);
      const sources = new Map<string, ResolvedImport | null>();
      targets.set(node.id, sources);

      for (const raw of snap.extractImports(node.absPath)) {
        const hit = snap.resolve(
          importerDir,
          raw.source,
          node.absPath,
        );

        sources.set(
          raw.source,
          hit ? { to: hit.id, ...(hit.repo ? { repo: hit.repo } : {}) } : null,
        );

        if (!hit) continue;

        addImport(
          node,
          hit.id,
          raw.kind,
          raw.specifiers,
          raw.line,
          raw.nameLine,
          hit.repo,
          indexes,
          raw.sideEffect,
          raw.importRange,
        );
      }
    }
  }

  for (const { snapshot: snap, nodes } of inputs) {
    for (const node of nodes) {
      for (const edge of node.out) {
        const targetSnap = edge.repo ? byName.get(edge.repo) : snap;
        const target = targetSnap?.fileMap[edge.to];

        if (!target) continue;

        createImportedByEdges(
          target,
          node.id,
          edge.kind,
          edge.specifiers,
          edge.line,
          edge.nameLine,
          edge.repo && snap.name ? snap.name : undefined,
          indexes,
          edge.sideEffect,
          edge.importRange,
        );
      }
    }
  }

  for (const { snapshot: snap, nodes } of inputs) {
    for (const node of nodes) {
      snap.fillExports(
        snap.fileMap,
        node.id,
        snap.resolveExports,
      );
    }
  }
}
