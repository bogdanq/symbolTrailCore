/** Единый файловый конус по старым и новым рёбрам всех выбранных снимков. */
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import {
  outEdgesChanged,
  readOutgoingEdges,
  readStoredRepoState,
  readWorldResolutionDependencies,
  type IndexDb,
  type RepoWritePlan,
} from "../../../sqlite/store.ts";
import { invalidateDependents } from "./dependents.ts";
import { parsedFilesOf } from "../parse/cache.ts";

export function invalidateWorld(
  db: IndexDb,
  snapshots: RootSnapshot[],
  plans: Record<string, RepoWritePlan | null>,
  quiet: Record<string, boolean>,
): void {
  if (snapshots.every((snap) => quiet[snap.name])) return;

  const consumers = new Map<string, Set<string>>();
  const pending = new Set<string>();
  const key = (repo: string, file: string) => `${repo}\0${file}`;
  const addEdge = (
    repo: string,
    file: string,
    targetRepo: string,
    target: string,
  ) => {
    const id = key(targetRepo, target);
    const group = consumers.get(id) ?? new Set<string>();

    group.add(key(repo, file));
    consumers.set(id, group);
  };

  for (const row of readWorldResolutionDependencies(db)) {
    addEdge(
      row.repo,
      row.consumer,
      row.targetRepo,
      row.target,
    );
  }

  for (const snap of snapshots) {
    const prev = readStoredRepoState(db, snap.name);
    let plan = plans[snap.name];

    if (plan && prev) {
      plan = invalidateDependents(
        db,
        snap.name,
        prev,
        Object.keys(snap.fileMap),
        plan,
        snap.fileMap,
        parsedFilesOf(snap.fileMap),
      );
      plans[snap.name] = plan;
    }

    if (!quiet[snap.name]) {
      const ids = plan
        ? [
            ...plan.files,
            ...(plan.resolve ?? []),
            ...plan.edges,
            ...plan.exports,
          ]
        : Object.keys(snap.fileMap);

      for (const id of ids) {
        pending.add(key(snap.name, id));
      }

      for (const id of Object.keys(prev?.files ?? {})) {
        if (!snap.fileMap[id]) {
          pending.add(key(snap.name, id));
        }
      }
    }

    const oldOut = readOutgoingEdges(db, snap.name);

    for (const node of Object.values(snap.fileMap)) {
      if (outEdgesChanged(oldOut[node.id], node.out)) {
        pending.add(key(snap.name, node.id));
      }

      for (const edge of node.out) {
        addEdge(
          snap.name,
          node.id,
          edge.repo ?? snap.name,
          edge.to,
        );
      }
    }
  }

  const queue = [...pending];

  for (let index = 0; index < queue.length; index++) {
    for (const consumer of consumers.get(queue[index]!) ?? []) {
      if (pending.has(consumer)) continue;

      pending.add(consumer);
      queue.push(consumer);
    }
  }

  for (const snap of snapshots) {
    const ids = Object.keys(snap.fileMap).filter((id) =>
      pending.has(key(snap.name, id)),
    );

    if (!ids.length) continue;

    const plan = plans[snap.name];

    if (!plan && !quiet[snap.name]) continue;

    const next = plan ?? { files: [], edges: [], exports: [], blame: [] };
    const changed = new Set(next.files);
    const merge = (old: string[]) => [...new Set([...old, ...ids])].sort();

    plans[snap.name] = {
      ...next,
      resolve: merge(next.resolve ?? []).filter((id) => !changed.has(id)),
      edges: merge(next.edges),
      exports: merge(next.exports),
    };
    quiet[snap.name] = false;
  }
}
