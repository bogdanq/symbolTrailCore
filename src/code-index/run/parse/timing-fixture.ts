import type { TestContext } from "node:test";
import Piscina from "piscina";
import type { WorkerJob, WorkerResult } from "./worker-protocol.ts";

export function timingFixture(test: TestContext) {
  const previousJobs = process.env.FILEGRAPH_JOBS;
  const previousProfile = process.env.FILEGRAPH_PROFILE;

  test.after(() => {
    if (previousJobs === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previousJobs;

    if (previousProfile === undefined) delete process.env.FILEGRAPH_PROFILE;

    else process.env.FILEGRAPH_PROFILE = previousProfile;
  });

  process.env.FILEGRAPH_JOBS = "2";
  process.env.FILEGRAPH_PROFILE = "1";
  const clock = { now: 1000 };

  test.mock.method(
    performance,
    "now",
    () => clock.now,
  );

  const pending = new Map<string, (result: WorkerResult) => void>();

  test.mock.method(
    Piscina.prototype,
    "run",
    (job: WorkerJob) =>
      new Promise<WorkerResult>((resolve) => {
        pending.set(`${job.repo}/${job.fileId}`, resolve);
      }),
  );

  const output: string[] = [];

  test.mock.method(
    console,
    "log",
    (line: unknown) => {
      if (typeof line === "string" && line.startsWith("profile parse ")) {
        output.push(line.slice("profile parse ".length));
      }
    },
  );

  return { clock, pending, output };
}
