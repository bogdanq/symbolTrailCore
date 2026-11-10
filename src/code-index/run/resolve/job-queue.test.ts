/** Планировщик проверяется без процессов: выдача, завершения и локальность корней. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { createSemanticQueue, type SemanticSchedule } from "./job-queue.ts";
import type { SemanticJob } from "./protocol.ts";

const schedules: SemanticSchedule[] = ["files", "affinity"];

function jobsOf(
  roots: { name: string; files: number; facts?: number }[],
): SemanticJob[] {
  const jobs: SemanticJob[] = [];

  for (const root of roots) {
    for (let file = 0; file < root.files; file += 1) {
      jobs.push({
        seq: jobs.length,
        name: root.name,
        fileId: `${file}.ts`,
        facts: Array.from({ length: root.facts ?? 1 }, (_, index) => ({
          role: "decl",
          name: `value${index}`,
          symbol: `value${index}`,
          line: 1,
        })),
        imports: new Map(),
        libs: [],
      });
    }
  }

  return jobs;
}

function execute(jobs: readonly SemanticJob[], schedule: SemanticSchedule) {
  const queue = createSemanticQueue(
    jobs,
    7,
    schedule,
  );

  const histories = new Map<number, SemanticJob[]>();
  const running = new Map<number, { job: SemanticJob; end: number }>();
  const completed: SemanticJob[] = [];
  let clock = 0;

  function dispatch(worker: number): void {
    const job = queue.next(worker);

    if (!job) return;

    const history = histories.get(worker) ?? [];
    history.push(job);
    histories.set(worker, history);

    running.set(worker, {
      job,
      end: clock + Math.max(1, job.facts.length) * 10 + (job.seq % 7),
    });
  }

  for (let worker = 0; worker < queue.workerCount; worker += 1)
    dispatch(worker);

  while (running.size > 0) {
    const [worker, task] = [...running.entries()].reduce((left, right) =>
      left[1].end <= right[1].end ? left : right,
    );

    clock = task.end;
    running.delete(worker);
    completed.push(task.job);
    queue.complete(worker);
    dispatch(worker);
  }

  assert.equal(completed.length, jobs.length);
  assert.equal(new Set(completed.map((job) => job.seq)).size, jobs.length);

  for (const job of completed) assert.equal(job, jobs[job.seq]);

  for (const history of histories.values()) {
    const transitions = history
      .map((job) => job.name)
      .filter((name, index, names) => index === 0 || name !== names[index - 1]);

    assert.equal(new Set(transitions).size, transitions.length);
  }

  if (schedule === "affinity") {
    const counts = new Map<string, number>();

    for (const job of jobs)
      counts.set(job.name, (counts.get(job.name) ?? 0) + 1);

    for (const [name, owners] of ownersOf(histories)) {
      assert.ok(
        owners.size <= Math.ceil(counts.get(name)! / queue.filesPerSession),
      );
    }
  }

  return { queue, histories };
}

function ownersOf(histories: Map<number, SemanticJob[]>) {
  const owners = new Map<string, Set<number>>();

  for (const [worker, history] of histories) {
    for (const job of history) {
      const workers = owners.get(job.name) ?? new Set<number>();
      workers.add(worker);
      owners.set(job.name, workers);
    }
  }

  return owners;
}

for (const schedule of schedules) {
  it(`issues every original file once without mutation or root revisits (${schedule})`, () => {
    const jobs = jobsOf([
      { name: "small", files: 3, facts: 0 },
      { name: "large", files: 800, facts: 3 },
      { name: "other", files: 300, facts: 2 },
    ]);

    const before = structuredClone(jobs);

    for (const job of jobs) {
      Object.freeze(job.facts);
      Object.freeze(job);
    }

    Object.freeze(jobs);
    execute(jobs, schedule);
    assert.deepEqual(jobs, before);
  });

  it(`has no workers for an empty queue (${schedule})`, () => {
    const queue = createSemanticQueue(
      [],
      7,
      schedule,
    );

    assert.equal(queue.workerCount, 0);
    assert.equal(queue.next(0), undefined);
  });

  it(`requires exactly one completion for every issued file (${schedule})`, () => {
    const jobs = jobsOf([{ name: "app", files: 1 }]);

    const queue = createSemanticQueue(
      jobs,
      7,
      schedule,
    );

    assert.equal(queue.workerCount, 1);
    assert.throws(() => queue.complete(0), /has no active file/);
    assert.equal(queue.next(0), jobs[0]);
    assert.throws(() => queue.next(0), /still has an active file/);
    queue.complete(0);
    assert.throws(() => queue.complete(0), /has no active file/);
    assert.equal(queue.next(0), undefined);
  });

  it(`uses seven executors for a large single root (${schedule})`, () => {
    const jobs = jobsOf([{ name: "large", files: 7168 }]);
    const { histories } = execute(jobs, schedule);
    assert.equal(ownersOf(histories).get("large")?.size, 7);
  });
}

for (const scenario of [
  { files: 513, owners: 1 },
  { files: 1024, owners: 1 },
  { files: 1025, owners: 2 },
  { files: 4096, owners: 4 },
]) {
  it(`uses ${scenario.owners} owners for ${scenario.files} files with the default session limit`, () => {
    const jobs = jobsOf([{ name: "app", files: scenario.files }]);
    const { queue, histories } = execute(jobs, "affinity");

    assert.equal(queue.filesPerSession, 1024);
    assert.equal(queue.workerCount, scenario.owners);
    assert.equal(ownersOf(histories).get("app")?.size, scenario.owners);
  });
}

it("keeps files FIFO regardless of which executor completes first", () => {
  const jobs = jobsOf([{ name: "app", files: 8 }]);

  const queue = createSemanticQueue(
    jobs,
    3,
    "files",
  );

  assert.equal(queue.next(0), jobs[0]);
  assert.equal(queue.next(1), jobs[1]);
  assert.equal(queue.next(2), jobs[2]);
  queue.complete(2);
  assert.equal(queue.next(2), jobs[3]);
  queue.complete(0);
  assert.equal(queue.next(0), jobs[4]);
});

it("limits root owners by an explicit 512 files per session while sharing its cursor", () => {
  const jobs = jobsOf([{ name: "app", files: 1025 }]);

  const queue = createSemanticQueue(
    jobs,
    7,
    "affinity",
    512,
  );

  assert.equal(queue.filesPerSession, 512);
  assert.equal(queue.workerCount, 3);
  assert.equal(queue.next(0)?.seq, 0);
  assert.equal(queue.next(1)?.seq, 1);
  assert.equal(queue.next(2)?.seq, 2);
  queue.complete(0);

  for (let index = 3; index < jobs.length; index += 1) {
    assert.equal(queue.next(0)?.seq, index);
    queue.complete(0);
  }

  assert.equal(queue.next(0), undefined);
  queue.complete(1);
  queue.complete(2);
  assert.equal(queue.next(1), undefined);
  assert.equal(queue.next(2), undefined);
});

for (const filesPerSession of [64, 128, 256, 512]) {
  it(`limits root owners with ${filesPerSession} files per session`, () => {
    const jobs = jobsOf([{ name: "app", files: 257 }]);

    const queue = createSemanticQueue(
      jobs,
      7,
      "affinity",
      filesPerSession,
    );

    const count = Math.ceil(jobs.length / filesPerSession);
    assert.equal(queue.workerCount, count);
    assert.equal(queue.filesPerSession, filesPerSession);

    for (let worker = 0; worker < count; worker += 1) {
      assert.equal(queue.next(worker)?.seq, worker);
    }

    queue.complete(0);
    assert.equal(queue.next(0)?.seq, count);
  });
}

it("rejects nonpositive or noninteger files-per-session settings", () => {
  const jobs = jobsOf([{ name: "app", files: 1 }]);

  for (const filesPerSession of [0, -1, 1.5, NaN, Infinity, -Infinity]) {
    assert.throws(
      () =>
        createSemanticQueue(
          jobs,
          7,
          "affinity",
          filesPerSession,
        ),
      /Semantic files per session must be a positive integer/,
    );
  }
});

it("orders roots by descending fact weight", () => {
  const jobs = jobsOf([
    { name: "small", files: 10, facts: 1 },
    { name: "heavy", files: 2, facts: 20 },
    { name: "medium", files: 1, facts: 15 },
  ]);

  const queue = createSemanticQueue(
    jobs,
    3,
    "affinity",
  );

  assert.equal(queue.next(0)?.name, "heavy");
  assert.equal(queue.next(1)?.name, "medium");
  assert.equal(queue.next(2)?.name, "small");
});

it("keeps forty 500-file roots with one owner each", () => {
  const jobs = jobsOf(
    Array.from({ length: 40 }, (_, index) => ({
      name: `root${index}`,
      files: 500,
    })),
  );

  const { histories } = execute(jobs, "affinity");
  const owners = ownersOf(histories);
  assert.equal(owners.size, 40);

  for (const workers of owners.values()) assert.equal(workers.size, 1);
});

for (const scenario of [
  { files: 1827, owners: 4, filesPerSession: 512 },
  { files: 4096, owners: 7, filesPerSession: 512 },
  { files: 1827, owners: 2, filesPerSession: 1024 },
  { files: 4096, owners: 4, filesPerSession: 1024 },
]) {
  it(`issues the same single-root FIFO stream with ${scenario.owners} owners and ${scenario.filesPerSession} files per session as the file policy`, () => {
    const jobs = jobsOf([{ name: "large", files: scenario.files }]);

    const files = createSemanticQueue(
      jobs,
      scenario.owners,
      "files",
    );

    const affinity = createSemanticQueue(
      jobs,
      7,
      "affinity",
      scenario.filesPerSession,
    );

    assert.equal(affinity.workerCount, scenario.owners);

    for (let worker = 0; worker < scenario.owners; worker += 1) {
      assert.equal(affinity.next(worker), files.next(worker));
    }

    for (let index = scenario.owners; index < jobs.length; index += 1) {
      const worker = (index * 5) % scenario.owners;
      files.complete(worker);
      affinity.complete(worker);
      assert.equal(affinity.next(worker), files.next(worker));
    }

    for (let worker = 0; worker < scenario.owners; worker += 1) {
      files.complete(worker);
      affinity.complete(worker);
      assert.equal(affinity.next(worker), undefined);
      assert.equal(files.next(worker), undefined);
    }
  });
}

it("caps a 513-file root at two owners with 512 files per session and uses one shared sequence", () => {
  const jobs = jobsOf([{ name: "app", files: 513 }]);

  const queue = createSemanticQueue(
    jobs,
    7,
    "affinity",
    512,
  );

  assert.equal(queue.workerCount, 2);
  assert.equal(queue.next(0)?.seq, 0);
  assert.equal(queue.next(1)?.seq, 1);
  queue.complete(1);
  assert.equal(queue.next(1)?.seq, 2);
  queue.complete(1);
  assert.equal(queue.next(1)?.seq, 3);
});
