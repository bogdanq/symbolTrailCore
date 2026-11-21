/** Общий обход file-map: out → зеркало in → fillExports. Resolve снаружи. */
import * as path from "path";
import { addIncomingEdge, addOutgoingEdge } from "./edges/add.ts";
import { EdgeIndexes } from "./edges/indexes.ts";
import type { Node, RawImport, ResolveFn } from "./types.ts";
import { bindResolvedImports, type ResolvedImport } from "./import-targets.ts";
import type { FileGraphContext } from "./context.ts";

/** Цель resolve для исходящих рёбер. `repo` только при другом снимке. */
type WireResolveHit = { id: string; repo?: string };

type WireResolveFn = (
  importerDir: string,
  source: string,
  importerFile?: string,
) => WireResolveHit | null;

export type WireSnapshot = {
  context?: FileGraphContext;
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

type WireInput = { snapshot: WireSnapshot; nodes: Node[] };

function wireOutgoing(input: WireInput, indexes: EdgeIndexes): void {
  const { snapshot, nodes } = input;
  const targets = new Map<string, Map<string, ResolvedImport | null>>();
  bindResolvedImports((snapshot.context ??= {}), targets);

  for (const node of nodes) {
    const importerDir = path.dirname(node.absPath);
    const sources = new Map<string, ResolvedImport | null>();
    targets.set(node.id, sources);

    for (const raw of snapshot.extractImports(node.absPath)) {
      const hit = snapshot.resolve(
        importerDir,
        raw.source,
        node.absPath,
      );

      sources.set(
        raw.source,
        hit ? { to: hit.id, ...(hit.repo ? { repo: hit.repo } : {}) } : null,
      );

      if (hit)
        addOutgoingEdge(
          node,
          { ...raw, file: hit.id, repo: hit.repo },
          indexes,
        );
    }
  }
}

function wireIncoming(
  input: WireInput,
  byName: ReadonlyMap<string, WireSnapshot>,
  indexes: EdgeIndexes,
): void {
  const { snapshot, nodes } = input;

  for (const node of nodes) {
    for (const edge of node.out) {
      const targetSnapshot = edge.repo ? byName.get(edge.repo) : snapshot;
      const target = targetSnapshot?.fileMap[edge.to];

      if (!target) continue;

      addIncomingEdge(
        target,
        {
          ...edge,
          file: node.id,
          repo: edge.repo && snapshot.name ? snapshot.name : undefined,
        },
        indexes,
      );
    }
  }
}

/** Сначала out всех снимков, затем in всех, затем витрины exports. */
export function wireFileGraph(snapshots: WireSnapshot[]): void {
  const indexes = new EdgeIndexes();
  const byName = new Map<string, WireSnapshot>();

  const inputs = snapshots.map((snapshot) => ({
    snapshot,
    nodes: Object.values(snapshot.fileMap),
  }));

  for (const snapshot of snapshots) {
    if (snapshot.name && !byName.has(snapshot.name))
      byName.set(snapshot.name, snapshot);
  }

  for (const input of inputs) wireOutgoing(input, indexes);

  for (const input of inputs)
    wireIncoming(
      input,
      byName,
      indexes,
    );

  for (const { snapshot, nodes } of inputs) {
    for (const node of nodes) {
      snapshot.fillExports(
        snapshot.fileMap,
        node.id,
        snapshot.resolveExports,
      );
    }
  }
}
