import * as path from "node:path";
import type { Node } from "../../../file-graph/types.ts";
import { indexRootOf, normPath } from "../../resolution/paths.ts";
import type { TscWorld } from "../world.ts";

type SessionFiles = {
  root: string | undefined;
  absToId: Map<string, string>;
  files: Node[];
  openFiles: string[];
};

const filesBySnapshot = new WeakMap<
  Record<string, Node>,
  WeakMap<TscWorld, SessionFiles>
>();

export function sessionFiles(fileMap: Record<string, Node>, world?: TscWorld) {
  let worlds = filesBySnapshot.get(fileMap);
  const previous = world ? worlds?.get(world) : undefined;

  if (previous) return previous;

  const files = Object.values(fileMap).filter(
    (file) =>
      file.absPath &&
      !file.absPath.includes(`${path.sep}node_modules${path.sep}`),
  );

  const absToId = new Map<string, string>();

  for (const file of files) {
    absToId.set(
      normPath(world?.physicalPath(file.absPath) ?? file.absPath),
      file.id,
    );
  }

  const result: SessionFiles = {
    root: indexRootOf(fileMap),
    absToId,
    files,
    openFiles: files.map((file) => file.absPath),
  };

  // Обычный buildFactsMap допускает изменяемую карту; кешируем только снимок мира.
  if (world) {
    if (!worlds) {
      worlds = new WeakMap();
      filesBySnapshot.set(fileMap, worlds);
    }

    worlds.set(world, result);
  }

  return result;
}
