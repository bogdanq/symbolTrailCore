import assert from "node:assert/strict";
import type { PreparedFactsMaps } from "../../../../fact-graph/builder/prepare.ts";
import { bindLibCards } from "../../../../fact-graph/libraries/cards.ts";
import { describeJobs } from "../../jobs.ts";
import { semanticBytes } from "../../payload-window.ts";

export function originalLibraryRegistry() {
  const facts = [
    {
      role: "call" as const,
      name: "external",
      symbol: "call",
      line: 1,
      lib: { pkg: "outside", name: "external", i: 0 },
    },
  ];

  const catalog = { app: { "a.ts": { facts } } };

  bindLibCards(catalog.app, [
    { pkg: "outside", name: "external", signature: "original" },
  ]);

  const prepared: PreparedFactsMaps = {
    catalog,
    importedBySnap: new Map(),
    extractBySnap: new Map(),
    scopesBySnap: new Map(),
  };

  const work = describeJobs(
    [{ name: "app", path: "/fixture", fileMap: {} }],
    prepared,
  );

  assert.equal(work.jobs.length, 1);
  assert.equal("facts" in work.jobs[0]!, false);
  assert.equal(catalog.app["a.ts"].facts, facts);

  bindLibCards(catalog.app, [
    { pkg: "outside", name: "external", signature: "later" },
  ]);

  const job = work.materialize(work.jobs[0]!);
  assert.equal(job.facts, facts);
  assert.equal(job.facts[0], facts[0]);
  assert.equal(job.libs[0]?.signature, "original");
  assert.ok(work.jobs[0]!.payloadBytes >= semanticBytes(job));
  assert.equal(facts[0]!.lib.i, 0);
}
