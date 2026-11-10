import { file } from "../../facts-query/fixtures.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import type { FileMap, IndexRoot, QuerySource } from "../../types.ts";

export const DEPTH = 10_000;

export function fileId(index: number): string {
  return `${String(index).padStart(5, "0")}.js`;
}

function deepFiles(start: number, end: number, ring: boolean): FileMap {
  const fileMap: FileMap = {};

  for (let index = start; index < end; index++) {
    const next = (index + 1) % DEPTH;
    const closed = ring || index < DEPTH - 1;

    fileMap[fileId(index)] = file(fileId(index), {
      out: closed
        ? [{ to: fileId(next), kind: "import", specifiers: [], line: 1 }]
        : [],
    });
  }

  return fileMap;
}

export function deepSource(
  kind: "files" | "federated" | "repo",
  ring: boolean,
): QuerySource {
  if (kind === "repo") {
    const roots: IndexRoot[] = Array.from({ length: DEPTH }, (_, index) => ({
      name: fileId(index),
      path: `/fixture/${index}`,
      out:
        ring || index < DEPTH - 1
          ? [{ to: fileId((index + 1) % DEPTH), kind: "import", n: 1 }]
          : [],
    }));

    return indexFromMaps([], { root: "/fixture", roots });
  }

  if (kind === "files") {
    return graphFromMaps(
      deepFiles(
        0,
        DEPTH,
        ring,
      ),
      {},
      { root: "/fixture" },
    );
  }

  const graphs = ["a", "b"].map((repo, position) => {
    const fileMap = deepFiles(
      (position * DEPTH) / 2,
      ((position + 1) * DEPTH) / 2,
      ring,
    );

    for (const node of Object.values(fileMap)) {
      for (const edge of node.out) {
        edge.repo = Number.parseInt(edge.to, 10) < DEPTH / 2 ? "a" : "b";
      }
    }

    return graphFromMaps(
      fileMap,
      {},
      { root: `/fixture/${repo}` },
      { repo },
    );
  });

  return indexFromMaps(graphs, { root: "/fixture" });
}
