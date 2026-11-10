import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import { it } from "node:test";
import { buildFactsMaps } from "../../../fact-graph/builder/build.ts";
import { libCards } from "../../../fact-graph/libraries/cards.ts";
import { API } from "../../../ts-runtime/sync.ts";
import { createFileResolver } from "../file-context.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import { fixture } from "./file-queue-fixture.ts";
import { observeSessions, observeWorkers } from "./file-queue-observers.ts";

it("uses both workers for one root, sends one shared init and returns only file results", async (test) => {
  const files = Object.fromEntries(
    Array.from({ length: 8 }, (_, index) => [
      `file-${index}.ts`,
      `export function make${index}() { return { exact${index}() {} }; }\nmake${index}().exact${index}();`,
    ]),
  );

  const { snapshots } = fixture(test, { app: files });
  const histories = observeWorkers(test);

  const parallel = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 2, schedule: "files", executor: "processes" },
  );

  assert.equal(histories.length, 2);

  assert.ok(
    histories.every(
      (history) =>
        history.jobs > 0 &&
        history.init === 1 &&
        history.opened === 1 &&
        history.closed === 1,
    ),
  );

  test.mock.restoreAll();
  syncBuiltinESMExports();

  const serial = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 1 },
  );

  assert.deepEqual(parallel, serial);
  assert.deepEqual(parallel, buildFactsMaps(snapshots));
  assert.deepEqual(libCards(parallel.app!), libCards(serial.app!));
});

it("reuses one session across files and closes it before switching roots or failing", (test) => {
  const { context, jobs } = fixture(test, {
    a: {
      "maker.ts": "function make() { return new class { exact() {} }; }",
      "one.ts": "export const first = make().exact();",
      "two.ts": "export const second = make().exact();",
    },
    b: {
      "maker.ts": "function make() { return new class { another() {} }; }",
      "entry.ts": "export const other = make().another();",
    },
  });

  const counts = observeSessions(test);

  const resolver = createFileResolver(context, () => {});

  test.after(() => resolver.close());

  const first = jobs.find(
    (job) => job.name === "a" && job.fileId === "one.ts",
  )!;

  const second = jobs.find(
    (job) => job.name === "a" && job.fileId === "two.ts",
  )!;

  const other = jobs.find(
    (job) => job.name === "b" && job.fileId === "entry.ts",
  )!;

  const one = resolver.resolveFile(first);
  const two = resolver.resolveFile(second);
  assert.ok(one.facts);
  assert.ok(two.facts);
  assert.equal(counts.opens, 1);
  assert.equal(counts.closes, 0);

  assert.ok(
    one.facts.find((fact) => fact.role === "call" && fact.name === "exact")
      ?.origin,
  );

  assert.ok(
    two.facts.find((fact) => fact.role === "call" && fact.name === "exact")
      ?.origin,
  );

  const foreign = resolver.resolveFile(other);
  assert.ok(foreign.facts);
  assert.equal(counts.opens, 2);
  assert.equal(counts.closes, 1);

  assert.ok(
    foreign.facts.find(
      (fact) => fact.role === "call" && fact.name === "another",
    )?.origin,
  );

  assert.throws(
    () => resolver.resolveFile({ ...other, fileId: "missing.ts" }),
    /Unknown semantic file/,
  );

  assert.equal(counts.closes, 2);
  resolver.close();
  assert.equal(counts.closes, 2);
});

it("does not start TypeScript for files whose local facts need no semantic queries", (test) => {
  const { context, jobs } = fixture(test, {
    app: { "entry.ts": "export const version = 1;" },
  });

  const updates = test.mock.method(API.prototype, "updateSnapshot");

  const resolver = createFileResolver(context, () =>
    assert.fail("Unexpected TSC phase"),
  );

  test.after(() => resolver.close());
  const result = resolver.resolveFile(jobs[0]!);
  assert.ok(result.facts);
  assert.equal(updates.mock.callCount(), 0);
  assert.ok(result.facts.find((fact) => fact.name === "version"));
});
