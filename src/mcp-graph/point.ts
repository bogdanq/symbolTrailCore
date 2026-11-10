/** Резолв file id / absPath / витрина exports. Точку по facts ищет facts-query/. */
import type { Node } from "../code-index/file-graph/types";
import { graphsForRepo } from "./load";
import type { FileMap, GraphData, LoadedIndex } from "./types";

const SUFFIXES = ["", ".js", ".jsx", ".ts", ".tsx", "/index.js", "/index.ts"];

export function resolveFileId(fileMap: FileMap, file: string): string | null {
  if (fileMap[file]) return file;
  for (const suffix of SUFFIXES) {
    const candidate = file + suffix;
    if (fileMap[candidate]) return candidate;
  }
  for (const node of Object.values(fileMap)) {
    if (node.absPath === file) return node.id;
  }
  const tail = Object.keys(fileMap).filter(
    (id) => id === file || id.endsWith("/" + file),
  );
  return tail.length === 1 ? tail[0] : null;
}

export function fileNear(
  fileMap: FileMap,
  file: string,
): { file: string; name: string }[] {
  const needle = file.toLowerCase();
  return Object.keys(fileMap)
    .filter((id) => id.toLowerCase().includes(needle))
    .slice(0, 5)
    .map((id) => ({ file: id, name: id.split("/").pop() ?? id }));
}

export function definingFiles(fileMap: FileMap, symbol: string): string[] {
  return Object.values(fileMap)
    .filter((n: Node) => n.exports[symbol]?.file === n.id)
    .map((n) => n.id)
    .sort();
}

export type FileHit = { fileId: string; graph: GraphData };

export function resolveFileHits(
  index: LoadedIndex,
  file: string,
  repo?: string,
): FileHit[] {
  const out: FileHit[] = [];
  for (const graph of graphsForRepo(index, repo)) {
    const fileId = resolveFileId(graph.fileMap, file);
    if (fileId) out.push({ fileId, graph });
  }
  return out;
}

export function definingFileHits(
  index: LoadedIndex,
  symbol: string,
  repo?: string,
): FileHit[] {
  const out: FileHit[] = [];
  for (const graph of graphsForRepo(index, repo)) {
    for (const fileId of definingFiles(graph.fileMap, symbol)) {
      out.push({ fileId, graph });
    }
  }
  return out.sort(
    (a, b) =>
      (a.graph.repo ?? "").localeCompare(b.graph.repo ?? "") ||
      a.fileId.localeCompare(b.fileId),
  );
}

export function absOf(fileMap: FileMap, fileId: string | null): string | null {
  return fileId ? (fileMap[fileId]?.absPath ?? null) : null;
}
