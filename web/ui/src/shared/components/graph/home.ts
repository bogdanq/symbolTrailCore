import type { CanvasNode } from "./types";
import type { LayoutPoint } from "./layout/types";

export type HomeBox = {
  x: number;
  y: number;
  w: number;
  h: number;
};

function pathInFolder(path: string, folder: string): boolean {
  if (folder === "") {
    return true;
  }

  if (path === folder) {
    return true;
  }

  return path.startsWith(`${folder}/`);
}

export function folderBox(
  points: readonly LayoutPoint[],
  catalog: ReadonlyMap<string, CanvasNode>,
  folder: string,
): HomeBox | null {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let found = false;

  for (const point of points) {
    if (
      !inFolder(
        point.id,
        catalog,
        folder,
      )
    ) {
      continue;
    }

    found = true;
    const half = point.span / 2;
    minX = Math.min(minX, point.x - half);
    maxX = Math.max(maxX, point.x + half);
    minY = Math.min(minY, point.y - half);
    maxY = Math.max(maxY, point.y + half);
  }

  if (!found) {
    return null;
  }

  const pad = 0.8;

  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    w: maxX - minX + pad * 2,
    h: maxY - minY + pad * 2,
  };
}

function inFolder(
  id: string,
  catalog: ReadonlyMap<string, CanvasNode>,
  folder: string,
): boolean {
  const file = catalog.get(id)?.file;

  if (file !== undefined && file !== "") {
    return pathInFolder(file, folder);
  }

  const index = id.indexOf(":");
  const rest = index < 0 ? id : id.slice(index + 1);

  if (rest.startsWith("dir/") || rest.startsWith("door/")) {
    return false;
  }

  return pathInFolder(rest, folder);
}
