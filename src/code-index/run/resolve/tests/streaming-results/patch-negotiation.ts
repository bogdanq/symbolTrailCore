import assert from "node:assert/strict";
import { createSemanticQueue } from "../../job-queue.ts";
import type { SemanticJob } from "../../protocol.ts";
import { createWorkerDispatcher } from "../../worker-dispatch.ts";
import { Channel } from "./fixtures.ts";

export function patchNegotiation() {
  for (const factPatches of [false, true]) {
    const { facts, job } = negotiatedPayload();

    const channel = new Channel();

    const queue = createSemanticQueue(
      [job],
      1,
      "roots",
    );

    const dispatcher = createWorkerDispatcher(
      channel,
      0,
      queue,
      {
        stopped: () => false,
        completed: () => false,
        ready() {},
        done() {},
        observe() {},
        fail: assert.fail,
      },
      0,
    );

    channel.emit("message", {
      type: "ready",
      ...(factPatches ? { factPatches: true } : {}),
    });

    dispatcher.dispatch();
    const request = channel.requests[0]!;
    assert.equal(request.type, "job");

    if (request.type !== "job") assert.fail("Missing semantic job");

    assert.equal(facts[0]!.lib.i, 4);

    if (factPatches) {
      assert.equal(request.job.facts, facts);
      assert.equal(request.job.resultPatch, true);
      assert.deepEqual(request.job.libRemap, [[0, 0]]);
    }

    else {
      assert.notEqual(request.job.facts, facts);
      assert.equal(request.job.facts[0]!.lib!.i, 0);
      assert.equal(request.job.resultPatch, undefined);
      assert.equal(request.job.libRemap, undefined);
    }

    dispatcher.dispose();
  }
}

function negotiatedPayload() {
  const facts = [
    {
      role: "call" as const,
      name: "external",
      symbol: "external/call",
      line: 1,
      lib: { pkg: "outside", name: "external", i: 4 },
    },
  ];

  const job: SemanticJob = {
    seq: 0,
    name: "app",
    fileId: "entry.ts",
    facts,
    imports: new Map(),
    libs: [{ pkg: "outside", name: "external" }],
    libRemap: [[0, 0]],
    resultPatch: true,
  };

  return { facts, job };
}
