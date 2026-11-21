/** Вершины-файлы: id = путь относительно корня, словарь `id → Node`. */
import * as path from "path";
import type { FileTag, Node } from "./types.ts";

export function fileTag(relPath: string): FileTag | undefined {
  const parts = relPath.split(/[/\\]/);
  if (parts.includes("__tests__")) return "test";
  const base = parts[parts.length - 1] ?? "";
  if (/\.(?:test|spec)\./.test(base)) return "test";
  return undefined;
}

export function createRelativePath(allFilePaths: string[], projectRoot: string) {
  const nodes: Node[] = [];

  for (const absolutePath of allFilePaths) {
    const relPath = path.relative(projectRoot, absolutePath);
    const tag = fileTag(relPath);

    nodes.push({
      id: relPath,
      absPath: absolutePath,
      ...(tag ? { tag } : {}),
      in: [],
      out: [],
      exports: {},
    });
  }

  return nodes;
}

export function createFileMap(nodes: Node[]) {
  const fileMap: Record<string, Node> = {};

  for (const node of nodes) {
    fileMap[node.id] = node;
  }

  return fileMap;
}
