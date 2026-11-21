import * as path from "node:path";
import { fileTag } from "../../file-graph/nodes.ts";
import type { Node } from "../../file-graph/types.ts";

function nodeOf(root: string, id: string): Node {
  const tag = fileTag(id);

  return {
    id,
    absPath: path.resolve(root, id),
    ...(tag ? { tag } : {}),
    in: [],
    out: [],
    exports: {},
  };
}

export function skeletonMap(
  root: string,
  ids: readonly string[],
): Record<string, Node> {
  const fileMap: Record<string, Node> = {};

  for (const id of ids) fileMap[id] = nodeOf(root, id);

  return fileMap;
}
