import assert from "node:assert/strict";
import { it } from "node:test";
import { CardCache } from "./card-cache.ts";

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (error: Error) => void;

  const promise = new Promise<Value>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
}

function valueCache<Value>() {
  const cache = new CardCache(32, () => 0);

  const values = cache.namespace<Value>("values", {
    ttlMs: 100,
    weight: () => 1,
  });

  return { cache, values };
}

it("coalesces concurrent loads and reuses their completed value", async () => {
  const { values } = valueCache<{ text: string }>();

  const gate = deferred<{ text: string }>();
  const started = deferred<void>();
  let builds = 0;

  const build = () => {
    builds++;
    started.resolve();

    return gate.promise;
  };

  const first = values.loadAsync("key", build);
  const second = values.loadAsync("key", build);
  await started.promise;
  assert.equal(builds, 1);
  const value = { text: "ready" };
  gate.resolve(value);

  const received = await Promise.all([first, second]);

  assert.strictEqual(received[0], value);
  assert.strictEqual(received[1], value);
  assert.strictEqual(await values.loadAsync("key", build), value);
  assert.equal(builds, 1);
});

it("retries a rejected load after all concurrent callers receive its error", async () => {
  const { values } = valueCache<string>();

  const gate = deferred<string>();
  const started = deferred<void>();
  const failure = new Error("load failed");
  let builds = 0;

  const build = () => {
    builds++;
    started.resolve();

    return gate.promise;
  };

  const first = values.loadAsync("key", build);
  const second = values.loadAsync("key", build);
  const settled = Promise.allSettled([first, second]);
  await started.promise;
  gate.reject(failure);

  assert.deepEqual(await settled, [
    { status: "rejected", reason: failure },
    { status: "rejected", reason: failure },
  ]);

  assert.deepEqual(values.get("key"), { hit: false });

  const result = await values.loadAsync("key", async () => {
    builds++;

    return "recovered";
  });

  assert.equal(result, "recovered");
  assert.equal(builds, 2);
  assert.deepEqual(values.get("key"), { hit: true, value: "recovered" });
});

it("preserves an explicit set when an older pending load finishes", async () => {
  const { values } = valueCache<string>();

  const gate = deferred<string>();
  const started = deferred<void>();

  const old = values.loadAsync("key", () => {
    started.resolve();

    return gate.promise;
  });

  await started.promise;
  values.set("key", "fresh");
  gate.resolve("old");

  assert.equal(await old, "old");
  assert.deepEqual(values.get("key"), { hit: true, value: "fresh" });

  assert.equal(
    await values.loadAsync("key", async () => "unexpected"),
    "fresh",
  );
});

for (const scope of ["global", "manager namespace", "namespace"] as const) {
  it(`isolates new pending loads after ${scope} clear from older completions`, async () => {
    const { cache, values } = valueCache<string>();

    const other = cache.namespace<string>("other", {
      ttlMs: 100,
      weight: () => 1,
    });

    other.set("key", "other");
    const oldGate = deferred<string>();
    const oldStarted = deferred<void>();
    let builds = 0;

    const old = values.loadAsync("key", () => {
      builds++;
      oldStarted.resolve();

      return oldGate.promise;
    });

    await oldStarted.promise;

    if (scope === "global") cache.clear();

    else if (scope === "manager namespace") cache.clear("values");

    else values.clear();

    assert.deepEqual(
      other.get("key"),
      scope === "global" ? { hit: false } : { hit: true, value: "other" },
    );

    const freshGate = deferred<string>();
    const freshStarted = deferred<void>();

    const freshBuild = () => {
      builds++;
      freshStarted.resolve();

      return freshGate.promise;
    };

    const fresh = values.loadAsync("key", freshBuild);
    const concurrent = values.loadAsync("key", freshBuild);
    await freshStarted.promise;
    assert.equal(builds, 2);
    oldGate.resolve("old");
    assert.equal(await old, "old");
    assert.deepEqual(values.get("key"), { hit: false });

    const afterOldCompletion = values.loadAsync("key", async () => {
      builds++;

      return "unexpected";
    });

    freshGate.resolve("fresh");

    assert.deepEqual(
      await Promise.all([fresh, concurrent, afterOldCompletion]),
      ["fresh", "fresh", "fresh"],
    );

    assert.equal(builds, 2);
    assert.deepEqual(values.get("key"), { hit: true, value: "fresh" });
  });
}
