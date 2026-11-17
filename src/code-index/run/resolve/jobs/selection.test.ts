import assert from "node:assert/strict";
import { it } from "node:test";
import type { PreparedFactsMaps } from "../../../fact-graph/builder/prepare.ts";
import type { Fact } from "../../../fact-graph/model/types.ts";
import { describeJobs, jobsOf } from "../jobs.ts";

function facts(name: string): Fact[] {
  return [{ role: "decl", name, symbol: name, line: 1, args: [] }];
}

it("согласует отбор, порядок и владение фактами ленивой и полной очередей", () => {
  const snapshots = [
    { name: "z", path: "/z", fileMap: {} },
    { name: "a", path: "/a", fileMap: {} },
  ];

  const prepared: PreparedFactsMaps = {
    catalog: {
      z: {
        "skipped.ts": { facts: facts("skip") },
        "selected.ts": { facts: facts("last") },
      },
      a: { "selected.ts": { facts: facts("first") } },
    },
    importedBySnap: new Map(),
    extractBySnap: new Map([
      ["z", new Set(["selected.ts"])],
      ["a", new Set(["selected.ts"])],
    ]),
    scopesBySnap: new Map(),
  };

  const work = describeJobs(snapshots, prepared);
  const eager = jobsOf(snapshots, prepared);

  assert.deepEqual(
    work.jobs.map(({ name, fileId, seq }) => ({ name, fileId, seq })),
    [
      { name: "a", fileId: "selected.ts", seq: 1 },
      { name: "z", fileId: "selected.ts", seq: 0 },
    ],
  );

  for (const [index, descriptor] of work.jobs.entries()) {
    const job = work.materialize(descriptor);
    const copied = eager[index];
    assert.ok(copied);
    const { libRemap, resultPatch, ...payload } = job;
    assert.deepEqual(copied, payload);
    assert.notEqual(copied.facts, job.facts);
    assert.equal(job.facts, prepared.catalog[job.name]?.[job.fileId]?.facts);
  }

  const owned = jobsOf(
    snapshots,
    prepared,
    false,
  );

  assert.equal(owned[0]?.facts, prepared.catalog.a?.["selected.ts"]?.facts);
});
