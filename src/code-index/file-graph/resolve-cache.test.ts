import assert from "node:assert/strict";
import { it } from "node:test";
import { memoizeResolve } from "./resolve.ts";

for (const value of [undefined, null, "leaf.js"]) {
  it(`caches ${String(value)} without confusing it with an absent entry`, () => {
    let calls = 0;

    const resolve = memoizeResolve(() => {
      calls += 1;

      return value;
    });

    assert.equal(resolve("/app", "leaf"), value);
    assert.equal(resolve("/app", "leaf"), value);
    assert.equal(calls, 1);
  });
}

it("isolates cached targets by importer file and source", () => {
  let calls = 0;

  const resolve = memoizeResolve(() => ++calls);

  assert.equal(
    resolve(
      "/app",
      "leaf",
      "/app/a.js",
    ),
    1,
  );

  assert.equal(
    resolve(
      "/app",
      "leaf",
      "/app/b.js",
    ),
    2,
  );

  assert.equal(
    resolve(
      "/app",
      "other",
      "/app/a.js",
    ),
    3,
  );

  assert.equal(
    resolve(
      "/app",
      "leaf",
      "/app/a.js",
    ),
    1,
  );
});

it("propagates a resolver failure and retries the next request", () => {
  const failure = new Error("unavailable resolver");
  let calls = 0;

  const resolve = memoizeResolve(() => {
    calls += 1;

    if (calls === 1) throw failure;

    return "leaf.js";
  });

  assert.throws(
    () => resolve("/app", "leaf"),
    (error) => error === failure,
  );

  assert.equal(resolve("/app", "leaf"), "leaf.js");
  assert.equal(calls, 2);
});
