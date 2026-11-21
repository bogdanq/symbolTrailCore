import assert from "node:assert/strict";
import { createSemanticQueue } from "../../job-queue.ts";

export function retainedRootAssignment() {
  const jobs = ["first", "retained", "last"].map((name, seq) => ({
    seq,
    name,
    fileId: "index.ts",
    weight: 1,
    payloadBytes: 100,
  }));

  const queue = createSemanticQueue(
    jobs,
    2,
    "roots",
  );

  queue.assignWorkers(2, ["retained"]);

  assert.deepEqual(
    queue.jobsForWorker(0).map((job) => job.name),
    ["retained", "last"],
  );

  assert.equal(queue.next(0, "retained")?.name, "retained");
  assert.equal(queue.next(1, "retained")?.name, "first");
}
