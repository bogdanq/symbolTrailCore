import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { Worker } from "node:worker_threads";
import {
  indexDbRelative,
  openIndexRead,
  readRepo,
} from "../../../../../sqlite/store.ts";
import {
  createIndexRequest,
  createIndexService,
} from "../../../service/client.ts";
import type { SemanticResponse, SemanticUsage } from "../../protocol.ts";
import { fixture, MEMORY } from "./fixtures.ts";

export async function dependencyJournals(test: TestContext) {
  const f = fixture(test, ["app"]);
  const observed = observeWorkerUsage(test);

  let expected: unknown;

  for (const retainWarm of [false, true]) {
    observed.length = 0;
    const host = path.join(f.directory, `host-${retainWarm}`);
    fs.mkdirSync(host);

    const command = createIndexService({
      budget: { jobs: 4, memoryBytes: MEMORY },
      retainWarm,
    });

    test.after(() => command.close());

    await command.index(
      createIndexRequest(
        f.roots,
        "full",
        {
          cwd: host,
          blame: false,
          vectors: false,
          writeCatalog: false,
        },
      ),
      { onEvent: () => {} },
    );

    const completed = observed.filter((event) => event.type === "done");

    const released = observed.filter((event) => event.type === "released");

    assert.ok(completed.length > 0);
    assert.ok(released.length > 0);
    assert.equal(command.stats().warm.programsCreated, 1);
    assert.equal(command.stats().warm.workers, retainWarm ? 1 : 0);

    if (retainWarm) {
      assert.ok(completed.some((event) => event.usage.dependencyReads! > 0));
      assert.equal(released[0]!.usage.sessions.retainedApis, 1);
      assert.ok(command.stats().warm.owners[0]!.dependencyReads > 0);
    }

    else {
      assert.ok(observed.every((event) => event.usage.dependencyReads === 0));
      assert.equal(released[0]!.usage.sessions.retainedApis, 0);
    }

    expected = comparePublication(host, expected);

    await command.close();
    assert.equal(command.stats().warm.workers, 0);
  }
}

function observeWorkerUsage(test: TestContext) {
  const observed: { type: string; usage: SemanticUsage }[] = [];
  const emit = Worker.prototype.emit;

  test.mock.method(
    Worker.prototype,
    "emit",
    function (this: Worker, event: string | symbol, ...args: unknown[]) {
      const message = args[0] as SemanticResponse | undefined;

      if (event === "message" && message?.usage)
        observed.push({ type: message.type, usage: message.usage });

      return emit.call(
        this,
        event,
        ...args,
      );
    },
  );

  return observed;
}

function comparePublication(host: string, expected: unknown): unknown {
  const db = openIndexRead(path.join(host, indexDbRelative("full")));

  try {
    const saved = readRepo(db, "app");
    assert.ok(saved);
    assert.ok(saved.factsMap["index.ts"]?.facts.length);

    // Время двух самостоятельных публикаций не относится к семантике индекса.
    const comparable = { ...saved, meta: { ...saved.meta, at: "" } };

    if (expected) assert.deepEqual(comparable, expected);

    return comparable;
  }

  finally {
    db.close();
  }
}
