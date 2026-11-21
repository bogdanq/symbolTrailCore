import assert from "node:assert/strict";
import childProcess, { type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import { it, type TestContext } from "node:test";
import { createIndexer } from "./indexer.ts";

class FakeChild extends EventEmitter {
  connected = true;
  requests: unknown[] = [];

  send(message: unknown, callback?: (error: Error | null) => void): boolean {
    this.requests.push(message);
    callback?.(null);

    return true;
  }
}

function requestId(message: unknown): number {
  assert.ok(message && typeof message === "object" && "requestId" in message);
  assert.equal(typeof message.requestId, "number");

  return message.requestId as number;
}

for (const event of ["error", "exit"] as const) {
  it(`ignores a replaced indexer's late ${event} while the new build is pending`, async (test) => {
    const children = mockForkedChildren(test);

    const indexer = createIndexer({ mode: "isolated" });
    const run = { world: "app", roots: [{ name: "app", path: "/tmp" }] };

    const first = indexer.run(
      run,
      false,
      [],
      () => false,
    );

    const old = children[0]!;

    old.emit("message", {
      type: "done",
      requestId: requestId(old.requests[0]),
    });

    await first;
    old.connected = false;

    const second = indexer.run(
      run,
      false,
      [],
      () => false,
    );

    const current = children[1]!;

    if (event === "error")
      old.emit("error", new Error("Late old-worker failure"));

    else old.emit(
        "exit",
        1,
        null,
      );

    current.emit("message", {
      type: "done",
      requestId: requestId(current.requests[0]),
    });

    await second;
    assert.equal(children.length, 2);
  });
}

function mockForkedChildren(test: TestContext): FakeChild[] {
  const previous = process.env.FILEGRAPH_PERSISTENT_TS;
  delete process.env.FILEGRAPH_PERSISTENT_TS;
  const children: FakeChild[] = [];

  test.after(() => {
    test.mock.restoreAll();
    syncBuiltinESMExports();

    if (previous === undefined) delete process.env.FILEGRAPH_PERSISTENT_TS;

    else process.env.FILEGRAPH_PERSISTENT_TS = previous;
  });

  test.mock.method(
    childProcess,
    "fork",
    () => {
      const child = new FakeChild();
      children.push(child);

      return child as unknown as ChildProcess;
    },
  );

  syncBuiltinESMExports();

  return children;
}
