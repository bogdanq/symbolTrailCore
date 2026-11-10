import assert from "node:assert/strict";
import {
  bindLibCards,
  libCards,
} from "../../../../fact-graph/libraries/cards.ts";
import type { FactsMap } from "../../../../fact-graph/model/types.ts";
import { createSemanticQueue } from "../../job-queue.ts";
import { type SemanticDescriptor } from "../../jobs.ts";
import { PayloadWindow } from "../../payload-window.ts";
import type { SemanticJob } from "../../protocol.ts";
import { createResultFold } from "../../result-fold.ts";
import { createWorkerDispatcher } from "../../worker-dispatch.ts";
import { Channel } from "./fixtures.ts";

export function outOfOrderResults() {
  const {
    count,
    jobs,
    files,
    folded,
    flow,
    channels,
    materialized,
    completed,
    dispatchers,
    failure,
  } = streamingScenario();

  for (const channel of channels) channel.emit("message", { type: "ready" });

  assert.deepEqual(materialized, [0, 1]);
  assert.equal(flow.stats().activePayloadBytes, 2000);

  for (let seq = 1; seq < count; seq += 1) {
    channels[1]!.result(seq);
    assert.equal(completed.has(0), false);
    assert.ok(flow.stats().activePayloadBytes <= flow.limitBytes);
    assert.ok(materialized.length <= completed.size + 2);
  }

  assert.equal(completed.size, count - 1);
  channels[0]!.result(0);
  assert.equal(failure(), undefined);
  folded.finish();
  assert.equal(flow.stats().activePayloadBytes, 0);
  assert.equal(flow.stats().peakPayloadBytes, 2000);
  assert.equal(flow.stats().materializedJobs, count);
  assert.equal(flow.stats().bufferedResults, 0);

  assert.deepEqual(
    libCards(files).map((card) => card.signature),
    [undefined, ...jobs.map((job) => `(${job.seq}) => number`)],
  );

  for (const job of jobs) {
    assert.equal(files[job.fileId]!.facts[0]!.lib?.i, job.seq + 1);
  }

  for (const dispatcher of dispatchers) dispatcher.dispose();

  for (const channel of channels) {
    assert.equal(channel.listenerCount("message"), 0);
    assert.equal(channel.listenerCount("error"), 0);
    assert.equal(channel.listenerCount("exit"), 0);
  }
}

function streamingScenario() {
  const { count, jobs, files } = scenarioFiles(40);
  const catalog = { app: files };
  const folded = createResultFold(catalog, jobs);
  const flow = new PayloadWindow(2000);

  const queue = createSemanticQueue(
    jobs,
    3,
    "files",
  );

  const channels = Array.from({ length: 3 }, () => new Channel());

  const materialized: number[] = [];
  const completed = new Set<number>();
  let ready = 0;
  let failure: unknown;
  let dispatchers: ReturnType<typeof createWorkerDispatcher>[] = [];

  dispatchers = channels.map((channel, index) =>
    createWorkerDispatcher(
      channel,
      index,
      queue,
      {
        stopped: () => failure !== undefined,
        completed: () => completed.size === jobs.length,
        ready() {
          ready += 1;

          if (ready === channels.length) {
            for (const dispatcher of dispatchers) dispatcher.dispatch();
          }
        },
        done(job, result) {
          folded.accept(job, result);
          assert.equal(catalog.app[job.fileId]!.facts, result.facts);
          completed.add(job.seq);

          for (const dispatcher of dispatchers) dispatcher.dispatch();
        },
        observe() {},
        fail(error) {
          failure = error;
        },
      },
      0,
      undefined,
      {
        flow,
        materialize: (task) =>
          materializeJob(task as SemanticDescriptor, materialized),
      },
    ),
  );

  return {
    count,
    jobs,
    files,
    folded,
    flow,
    channels,
    materialized,
    completed,
    dispatchers,
    failure: () => failure,
  };
}

function scenarioFiles(count: number) {
  const jobs: SemanticDescriptor[] = Array.from(
    { length: count },
    (_, seq) => ({
      seq,
      name: "app",
      fileId: `${seq}.ts`,
      weight: 1,
      payloadBytes: 1000,
    }),
  );

  const files: FactsMap = Object.fromEntries(
    jobs.map((job) => [
      job.fileId,
      {
        facts: [
          { role: "call", name: "external", symbol: `raw-${job.seq}`, line: 1 },
        ],
      },
    ]),
  );

  bindLibCards(files, [{ pkg: "seed", name: "existing" }]);

  return { count, jobs, files };
}

function materializeJob(
  job: SemanticDescriptor,
  materialized: number[],
): SemanticJob {
  materialized.push(job.seq);

  return {
    seq: job.seq,
    name: job.name,
    fileId: job.fileId,
    facts: [
      { role: "call", name: "external", symbol: `raw-${job.seq}`, line: 1 },
    ],
    imports: new Map(),
    libs: [],
  };
}
