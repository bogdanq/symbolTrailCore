import type { RepoEdge } from "../types.ts";
import type { RootSnapshot } from "./model.ts";

export function foldRepoOut(snap: RootSnapshot): RepoEdge[] | undefined {
  const buckets = new Map<string, RepoEdge>();

  for (const node of Object.values(snap.fileMap)) {
    for (const edge of node.out) {
      if (!edge.repo || edge.repo === snap.name) continue;

      const key = `${edge.repo}\0${edge.kind}`;
      const existing = buckets.get(key);

      if (existing) existing.n += 1;

      else buckets.set(key, { to: edge.repo, kind: edge.kind, n: 1 });
    }
  }

  if (buckets.size === 0) return undefined;

  return [...buckets.values()];
}
