/** Один TS-проект имеет одного владельца; независимые проекты балансируются по весу. */
import type { SemanticTask } from "./task.ts";
import {
  groupRoots,
  assignRoots,
  DEFAULT_FILES_PER_SESSION,
  type RootJobs,
  type SemanticSchedule,
} from "./queue-roots.ts";

export type { SemanticSchedule } from "./queue-roots.ts";

class SemanticQueue<T extends SemanticTask> {
  readonly filesPerSession: number;
  workerCount: number;
  private readonly roots: RootJobs<T>[];
  private readonly directJobs: readonly T[] | undefined;
  private readonly active = new Set<number>();
  private readonly leases = new Map<number, RootJobs<T>>();
  private readonly assignments = new Map<RootJobs<T>, number>();
  private nextFile = 0;
  private nextRoot = 0;

  constructor(
    private readonly jobs: readonly T[],
    requestedWorkers: number,
    private readonly schedule: SemanticSchedule,
    filesPerSession = DEFAULT_FILES_PER_SESSION,
  ) {
    if (!Number.isInteger(filesPerSession) || filesPerSession < 1)
      throw new RangeError(
        `Semantic files per session must be a positive integer: ${filesPerSession}`,
      );

    this.filesPerSession = filesPerSession;

    const cap = Number.isFinite(requestedWorkers)
      ? Math.max(1, Math.floor(requestedWorkers))
      : 1;

    this.roots =
      schedule !== "files"
        ? groupRoots(
            jobs,
            cap,
            filesPerSession,
            schedule === "roots",
          )
        : [];

    const singleRoot = this.roots.length === 1 ? this.roots[0] : undefined;
    this.directJobs = schedule === "files" || singleRoot ? jobs : undefined;

    this.workerCount = Math.min(
      cap,
      this.directJobs
        ? (singleRoot?.limit ?? jobs.length)
        : this.roots.reduce((sum, root) => sum + root.limit, 0),
    );

    if (this.workerCount > 0) this.assignWorkers(this.workerCount);
  }

  assignWorkers(
    count: number,
    preferredOwners: readonly (string | undefined)[] = [],
  ): void {
    if (!Number.isInteger(count) || count < 1 || count > this.workerCount)
      throw new RangeError(`Invalid semantic worker assignment: ${count}`);

    if (
      this.active.size ||
      this.nextFile ||
      this.roots.some((root) => root.cursor !== 0)
    )
      throw new Error("Cannot reassign semantic projects after dispatch");

    this.workerCount = count;
    this.assignments.clear();

    if (this.schedule !== "roots") return;

    assignRoots(
      this.roots,
      this.assignments,
      count,
      preferredOwners,
    );
  }

  private assertWorker(workerId: number): void {
    if (
      !Number.isInteger(workerId) ||
      workerId < 0 ||
      workerId >= this.workerCount
    )
      throw new RangeError(`Unknown semantic worker: ${workerId}`);
  }

  private claimRoot(
    workerId: number,
    preferredRoot?: string,
    admit?: (job: T) => boolean,
  ): RootJobs<T> | undefined {
    while (this.nextRoot < this.roots.length) {
      const root = this.roots[this.nextRoot];

      if (
        root &&
        root.cursor !== root.jobs.length &&
        root.owners.size < root.limit
      )
        break;

      this.nextRoot += 1;
    }

    const preferred = preferredRoot
      ? this.roots.findIndex(
          (root) =>
            (root.jobs[0]?.owner ?? root.jobs[0]?.name) === preferredRoot,
        )
      : -1;

    for (let offset = -1; offset < this.roots.length; offset += 1) {
      const index = offset < 0 ? preferred : offset;

      if (offset >= 0 && index === preferred) continue;

      if (index < this.nextRoot || index < 0) continue;

      const root = this.roots[index];
      const job = root?.jobs[root.cursor];

      if (
        this.schedule === "roots" &&
        root &&
        this.assignments.get(root) !== workerId
      )
        continue;

      if (
        !root ||
        !job ||
        root.owners.size === root.limit ||
        (admit && !admit(job))
      )
        continue;

      root.owners.add(workerId);
      this.leases.set(workerId, root);

      return root;
    }

    return undefined;
  }

  jobsForWorker(workerId: number): readonly T[] {
    this.assertWorker(workerId);

    return this.schedule === "roots"
      ? this.roots
          .filter((root) => this.assignments.get(root) === workerId)
          .flatMap((root) => root.jobs)
      : this.jobs;
  }

  next(
    workerId: number,
    preferredRoot?: string,
    admit?: (job: T) => boolean,
  ): T | undefined {
    if (this.workerCount === 0) return undefined;

    this.assertWorker(workerId);

    if (this.active.has(workerId))
      throw new Error(`Semantic worker ${workerId} still has an active file`);

    if (this.directJobs) {
      const job = this.directJobs[this.nextFile];

      if (!job || (admit && !admit(job))) return undefined;

      this.nextFile += 1;
      this.active.add(workerId);

      return job;
    }

    let root = this.leases.get(workerId);

    if (root && root.cursor === root.jobs.length) {
      root.owners.delete(workerId);
      this.leases.delete(workerId);
      root = undefined;
    }

    root ??= this.claimRoot(
      workerId,
      preferredRoot,
      admit,
    );

    const job = root?.jobs[root.cursor];

    if (!root || !job || (admit && !admit(job))) return undefined;

    root.cursor += 1;
    this.active.add(workerId);

    return job;
  }

  complete(workerId: number): void {
    this.assertWorker(workerId);

    if (!this.active.delete(workerId))
      throw new Error(`Semantic worker ${workerId} has no active file`);
  }
}

export function createSemanticQueue<T extends SemanticTask>(
  jobs: readonly T[],
  requestedWorkers: number,
  schedule: SemanticSchedule,
  filesPerSession?: number,
) {
  const queue = new SemanticQueue(
    jobs,
    requestedWorkers,
    schedule,
    filesPerSession,
  );

  return {
    get workerCount() {
      return queue.workerCount;
    },
    filesPerSession: queue.filesPerSession,
    assignWorkers: queue.assignWorkers.bind(queue),
    jobsForWorker: queue.jobsForWorker.bind(queue),
    next: queue.next.bind(queue),
    complete: queue.complete.bind(queue),
  };
}
