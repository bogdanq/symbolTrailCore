/** Чистый расчёт изменённых слоёв по уже прочитанному состоянию. */
import type { OutEdge } from "../../../code-index/file-graph";
import type { RepoMaps, RepoWritePlan, StoredRepoState } from "../../types";
import type { ContentScan } from "./source-state.ts";

export function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)].sort();
}

export function outEdgesChanged(
  prev: OutEdge[] | undefined,
  next: OutEdge[],
): boolean {
  const a = [...(prev ?? [])].map(edgeKey).sort();
  const b = next.map(edgeKey).sort();

  if (a.length !== b.length) return true;

  return a.some((k, i) => k !== b[i]);
}

function edgeKey(edge: OutEdge): string {
  const specs = [...edge.specifiers].sort().join(",");

  const range = edge.importRange ? JSON.stringify(edge.importRange) : "";

  return `${edge.to}\0${edge.kind}\0${edge.repo ?? ""}\0${specs}\0${edge.line ?? ""}\0${edge.sideEffect ?? ""}\0${range}`;
}

export type RepoPlanInput = {
  prev: StoredRepoState | undefined;
  maps: RepoMaps;
  /** id, у которых сменился resolve `to` (или нужно обновить out при том же hash). */
  edgeDirty?: string[];
  /** barrels: текст тот же, цель сменила exports. */
  exportDirty?: string[];
  /** файлы в git diff vs prev HEAD, либо blame-sha не предок HEAD (пусто prev → все id). */
  blameDirty?: string[] | "all";
  /** Уже посчитанный проход size/mtime/hash. Без него план считает сам, один раз. */
  content?: ContentScan;
};

export function calculateRepoWrite(
  args: RepoPlanInput & { prev: StoredRepoState; content: ContentScan },
): RepoWritePlan {
  const { prev, maps } = args;

  const scanned = args.content;

  const files = scanned.files.filter((id) => maps.fileMap[id]);

  const stamps = scanned.stamps.filter((id) => maps.fileMap[id]);

  const edges: string[] = [];
  const exports: string[] = [];
  const changed = new Set(files);
  const edgeHint = new Set(args.edgeDirty ?? []);
  const exportHint = new Set(args.exportDirty ?? []);

  for (const id of Object.keys(maps.fileMap)) {
    if (changed.has(id)) continue;

    if (edgeHint.has(id)) edges.push(id);

    if (exportHint.has(id)) exports.push(id);
  }

  let blame: string[];

  if (prev.headSha == null || prev.headSha === "") {
    blame = Object.keys(maps.fileMap);
  }

  else if (args.blameDirty === "all") {
    blame = Object.keys(maps.fileMap);
  }

  else {
    blame = [...(args.blameDirty ?? []), ...files].filter(
      (id) => maps.fileMap[id],
    );
  }

  return {
    files: uniqueIds(files),
    edges: uniqueIds(edges),
    exports: uniqueIds(exports),
    blame: uniqueIds(blame),
    stamps: uniqueIds(stamps),
  };
}
