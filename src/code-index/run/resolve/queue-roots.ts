/** Один TS-проект имеет одного владельца; независимые проекты балансируются по весу. */
import type { SemanticTask } from "./task.ts";

export type SemanticSchedule = "roots" | "files" | "affinity";

export type RootJobs<T extends SemanticTask> = {
  jobs: T[];
  weight: number;
  cursor: number;
  limit: number;
  owners: Set<number>;
};

// Количество файлов на одну копию TS-контекста.
export const DEFAULT_FILES_PER_SESSION = 1024;

export function groupRoots<T extends SemanticTask>(
  jobs: readonly T[],
  cap: number,
  filesPerSession: number,
  onePerRoot = false,
): RootJobs<T>[] {
  const groups = new Map<string, RootJobs<T>>();

  for (const job of jobs) {
    const identity = job.owner ?? job.name;
    let root = groups.get(identity);

    if (!root) {
      root = {
        jobs: [],
        weight: 0,
        cursor: 0,
        limit: 0,
        owners: new Set(),
      };

      groups.set(identity, root);
    }

    root.jobs.push(job);
    root.weight += Math.max(1, "weight" in job ? job.weight : job.facts.length);
  }

  const roots = [...groups.values()].sort(
    (left, right) => right.weight - left.weight,
  );

  for (const root of roots) {
    root.limit = onePerRoot
      ? 1
      : Math.min(cap, Math.ceil(root.jobs.length / filesPerSession));
  }

  return roots;
}

export function assignRoots<T extends SemanticTask>(
  roots: readonly RootJobs<T>[],
  assignments: Map<RootJobs<T>, number>,
  count: number,
  preferredOwners: readonly (string | undefined)[],
): void {
  const weights = Array.from({ length: count }, () => 0);

  for (let worker = 0; worker < count; worker += 1) {
    const preferred = preferredOwners[worker];

    const root = preferred
      ? roots.find(
          (group) =>
            (group.jobs[0]?.owner ?? group.jobs[0]?.name) === preferred,
        )
      : undefined;

    if (!root || assignments.has(root)) continue;

    assignments.set(root, worker);
    weights[worker] = (weights[worker] ?? 0) + root.weight;
  }

  for (const root of roots) {
    if (assignments.has(root)) continue;

    let selected = 0;

    for (let worker = 1; worker < count; worker += 1) {
      if ((weights[worker] ?? 0) < (weights[selected] ?? 0)) selected = worker;
    }

    assignments.set(root, selected);
    weights[selected] = (weights[selected] ?? 0) + root.weight;
  }
}
