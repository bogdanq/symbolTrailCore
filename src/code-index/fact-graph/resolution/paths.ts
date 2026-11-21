/** Path / source helpers for origin stamping. */
import * as path from "path";
import type { Node } from "../../file-graph/types.ts";

/** Срез разрешения обходится по выбранным id, без сканирования всего снимка. */
export function* originFiles(
  fileMap: Record<string, Node>,
  ids?: ReadonlySet<string>,
): IterableIterator<Node> {
  if (!ids) {
    yield* Object.values(fileMap);

    return;
  }

  for (const id of ids) {
    const file = fileMap[id];

    if (file) yield file;
  }
}

export function indexRootOf(fileMap: Record<string, Node>): string | undefined {
  const file = Object.values(fileMap)[0];

  if (!file) return undefined;

  const hops = file.id.split(/[/\\]/).filter(Boolean);

  return path.resolve(file.absPath, ...hops.map(() => ".."));
}

export function normPath(p: string): string {
  return path.normalize(p).replace(/\\/g, "/").toLowerCase();
}
