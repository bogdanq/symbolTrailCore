import assert from "node:assert/strict";
import { it } from "node:test";
import { createSemanticQueue } from "./job-queue.ts";
import {
  semanticExecutor,
  semanticJobs,
  semanticSchedule,
} from "./scheduling.ts";
import type { SemanticJob } from "./protocol.ts";

function jobs(names: readonly string[], count: number): SemanticJob[] {
  return names.flatMap((name, root) =>
    Array.from({ length: count }, (_, file) => ({
      seq: root * count + file,
      name,
      fileId: `${file}.ts`,
      facts: [],
      imports: new Map(),
      libs: [],
    })),
  );
}

it("keeps a large root on one owner regardless of the CPU budget", () => {
  const queue = createSemanticQueue(
    jobs(["large"], 7000),
    8,
    "roots",
  );

  assert.equal(queue.workerCount, 1);
});

it("uses thread executors by default and validates an explicit executor", () => {
  const previous = process.env.FILEGRAPH_TSC_EXECUTOR;

  try {
    delete process.env.FILEGRAPH_TSC_EXECUTOR;
    assert.equal(semanticExecutor(), "threads");
    process.env.FILEGRAPH_TSC_EXECUTOR = "processes";
    assert.equal(semanticExecutor(), "processes");
    assert.equal(semanticExecutor("threads"), "threads");
    process.env.FILEGRAPH_TSC_EXECUTOR = "unsupported";

    assert.throws(
      () => semanticExecutor(),
      /Unsupported FILEGRAPH_TSC_EXECUTOR/,
    );
  }

  finally {
    if (previous === undefined) delete process.env.FILEGRAPH_TSC_EXECUTOR;

    else process.env.FILEGRAPH_TSC_EXECUTOR = previous;
  }
});

it("runs different roots in parallel without giving a root a second owner", () => {
  const input = jobs(["provider", "consumer", "other"], 2000);

  const queue = createSemanticQueue(
    input,
    2,
    "roots",
  );

  const owners = new Map<string, number>();
  let completed = 0;
  assert.equal(queue.workerCount, 2);
  const first = queue.next(0)!;
  const second = queue.next(1)!;
  assert.notEqual(first.name, second.name);
  owners.set(first.name, 0);
  owners.set(second.name, 1);

  for (const worker of [0, 1]) {
    queue.complete(worker);
    completed += 1;
  }

  while (completed < input.length) {
    for (const worker of [0, 1]) {
      const job = queue.next(worker);

      if (!job) continue;

      const owner = owners.get(job.name);

      if (owner === undefined) owners.set(job.name, worker);

      else assert.equal(owner, worker);

      queue.complete(worker);
      completed += 1;
    }
  }

  assert.equal(owners.size, 3);
});

it("uses the shared budget by default and keeps legacy policies explicit", () => {
  const previous = {
    cap: process.env.FILEGRAPH_JOBS,
    jobs: process.env.FILEGRAPH_TSC_JOBS,
    schedule: process.env.FILEGRAPH_TSC_SCHEDULE,
  };

  try {
    process.env.FILEGRAPH_JOBS = "8";
    delete process.env.FILEGRAPH_TSC_JOBS;
    delete process.env.FILEGRAPH_TSC_SCHEDULE;
    assert.equal(semanticJobs(), 8);
    assert.equal(semanticSchedule(), "roots");
    assert.equal(semanticJobs(1), 1);
    assert.equal(semanticSchedule("files"), "files");
    assert.equal(semanticSchedule("affinity"), "affinity");
  }

  finally {
    for (const [name, value] of [
      ["FILEGRAPH_JOBS", previous.cap],
      ["FILEGRAPH_TSC_JOBS", previous.jobs],
      ["FILEGRAPH_TSC_SCHEDULE", previous.schedule],
    ]) {
      if (value === undefined) delete process.env[name!];

      else process.env[name!] = value;
    }
  }
});
