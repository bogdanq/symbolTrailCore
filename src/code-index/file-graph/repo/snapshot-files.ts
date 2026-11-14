/** Владение абсолютным путём: явно выбранный вложенный корень приоритетнее родителя. */
import * as path from "node:path";
import type { Node } from "../types.ts";
import type { RootSnapshot } from "./model.ts";

export type ResolvedFile = { id: string; repo: string };

function isInside(abs: string, root: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(abs));

  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function snapshotFile(snapshot: RootSnapshot, abs: string): Node | undefined {
  if (!isInside(abs, snapshot.path)) return undefined;

  const id = path.relative(snapshot.path, abs).split(path.sep).join("/");
  const node = snapshot.fileMap[id];

  return node?.absPath === abs ? node : undefined;
}

export function findResolved(
  abs: string,
  snapshots: RootSnapshot[],
): ResolvedFile | null {
  let hit: ResolvedFile | null = null;
  let rootLength = -1;

  for (const snap of snapshots) {
    const node = snapshotFile(snap, abs);
    const length = path.resolve(snap.path).length;

    // Явно выбранный вложенный корень имеет приоритет перед охватывающим его родителем.
    if (!node || length <= rootLength) continue;

    hit = { id: node.id, repo: snap.name };
    rootLength = length;
  }

  return hit;
}

/** Абсолютный путь → снимок; вложенный корень побеждает охватывающий. */
export function snapshotFiles(
  snapshots: RootSnapshot[],
): Map<string, ResolvedFile> {
  const files = new Map<string, ResolvedFile>();
  const rootLengths = new Map<string, number>();

  for (const snap of snapshots) {
    const length = path.resolve(snap.path).length;

    for (const node of Object.values(snap.fileMap)) {
      const target = snapshotFile(snap, node.absPath);

      if (!target) continue;

      if (length <= (rootLengths.get(node.absPath) ?? -1)) continue;

      files.set(node.absPath, { id: target.id, repo: snap.name });
      rootLengths.set(node.absPath, length);
    }
  }

  return files;
}
