import assert from "node:assert/strict";
import { it } from "node:test";
import { decl, project } from "../facts-query/card/fixture.ts";
import {
  cachedModel,
  cachedModelAsync,
  cardBuildCount,
  cardModelRevision,
} from "../facts-query/model-cache.ts";

function modelGraph() {
  const graph = project({
    "a.js": [
      decl(
        "a.js",
        "foo",
        1,
      ),
    ],
  });

  graph.meta.version = "v1";

  return graph;
}

it("starts a new model epoch when a source returns to a previously seen version", () => {
  const graph = modelGraph();
  let builds = 0;
  const args = { file: "a.js", symbol: "foo" };

  const build = () => ({ build: ++builds, version: graph.meta.version });

  const first = cachedModel(
    graph,
    "context-incoming",
    args,
    build,
  );

  assert.strictEqual(
    cachedModel(
      graph,
      "context-incoming",
      {
        symbol: "foo",
        file: "a.js",
        more: "all",
      },
      build,
    ),
    first,
  );

  const initialRevision = cardModelRevision(graph);
  graph.meta.version = "v2";

  const second = cachedModel(
    graph,
    "context-incoming",
    args,
    build,
  );

  const secondRevision = cardModelRevision(graph);
  graph.meta.version = "v1";

  const third = cachedModel(
    graph,
    "context-incoming",
    args,
    build,
  );

  assert.deepEqual(
    [first, second, third],
    [
      { build: 1, version: "v1" },
      { build: 2, version: "v2" },
      { build: 3, version: "v1" },
    ],
  );

  assert.notStrictEqual(first, third);
  assert.ok(secondRevision > initialRevision);
  assert.ok(cardModelRevision(graph) > secondRevision);
  assert.equal(cardBuildCount(graph), 3);
});

it("keeps a newer model when an older async epoch finishes after a version change", async () => {
  const graph = modelGraph();
  const args = { name: "foo" };
  let release!: () => void;
  let started!: () => void;

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });

  const oldValue = { version: "v1", epoch: "old" };

  const old = cachedModelAsync(
    graph,
    "find",
    args,
    async () => {
      started();
      await gate;

      return oldValue;
    },
  );

  await ready;
  graph.meta.version = "v2";
  const currentValue = { version: "v2", epoch: "current" };

  const current = await cachedModelAsync(
    graph,
    "find",
    args,
    async () => currentValue,
  );

  release();
  assert.strictEqual(await old, oldValue);
  assert.strictEqual(current, currentValue);

  assert.strictEqual(
    await cachedModelAsync(
      graph,
      "find",
      args,
      async () => ({ version: "unexpected", epoch: "unexpected" }),
    ),
    currentValue,
  );

  graph.meta.version = "v1";
  const returnedValue = { version: "v1", epoch: "returned" };

  assert.strictEqual(
    await cachedModelAsync(
      graph,
      "find",
      args,
      async () => returnedValue,
    ),
    returnedValue,
  );

  assert.equal(cardBuildCount(graph), 3);
});
