import assert from "node:assert/strict";
import fs from "node:fs";
import { it, type TestContext } from "node:test";
import { closePersistentTscSessions } from "../../fact-graph/semantic/persistent-session.ts";
import { openTscSession } from "../../fact-graph/semantic/session.ts";
import { createTscWorld } from "../../fact-graph/semantic/world.ts";
import { openSharedFileSystem } from "../../ts-runtime/shared-files.ts";
import { API } from "../../ts-runtime/sync.ts";
import type { runIndex } from "../pipeline/index.ts";
import { acquireSharedContext } from "../resolve/source-provider.ts";
import { fixture, runTestCommand } from "./execution-fixture.ts";
import { SourceRegistry } from "./sources.ts";

it(
  "closes persistent TypeScript state and shared bytes at the public command boundary",
  { timeout: 20000 },
  async (test) => {
    persistentCommand(test);

    const { request, source, snapshot } = fixture(test);

    fs.writeFileSync(
      source,
      `
    function identity<T>(value: T): T { return value; }
    const result = identity({ precise() {} });
    result.precise();
  `,
    );

    const owners = persistentOwners(test);

    const sources = new SourceRegistry();

    const pipeline: typeof runIndex = async (_roots, _world, options) => {
      const context = await acquireSharedContext({
        snapshots: [snapshot],
        declarations: { app: {} },
      });

      assert.ok(context.sharedFiles);

      const world = createTscWorld(
        context.snapshots,
        context.declarations,
        openSharedFileSystem(context.sharedFiles),
      );

      // Старый потребитель API тоже принадлежит команде и удерживает её общий снимок.
      const session = openTscSession(
        snapshot.fileMap,
        undefined,
        world,
        true,
      );

      assert.ok(session);

      assert.ok(
        session.project.program
          .getSourceFile(source)
          ?.text.includes("identity"),
      );

      session.close();
      assert.ok(options?.beforePublish);
      await options.beforePublish();
    };

    const command = await runTestCommand(
      test,
      request,
      sources,
      pipeline,
    );

    assert.ok(owners.size > 0);
    assert.ok(command.stats().sources.bytes > 0);
    await command.close();
    assert.equal(command.stats().sources.bytes, 0);

    for (const owner of owners) {
      assert.throws(() => owner.updateSnapshot(), /TypeScript API is closed/);
    }
  },
);

function persistentCommand(test: TestContext): void {
  const names = [
    "FILEGRAPH_PERSISTENT_TS",
    "FILEGRAPH_TSC_EXECUTOR",
    "FILEGRAPH_TSC_CONFIG",
    "FILEGRAPH_JOBS",
  ];

  const previous = new Map(names.map((name) => [name, process.env[name]]));
  process.env.FILEGRAPH_PERSISTENT_TS = "1";
  process.env.FILEGRAPH_TSC_EXECUTOR = "threads";
  process.env.FILEGRAPH_JOBS = "2";
  delete process.env.FILEGRAPH_TSC_CONFIG;

  test.after(() => {
    closePersistentTscSessions();

    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];

      else process.env[name] = value;
    }
  });
}

function persistentOwners(test: TestContext) {
  const owners = new Set<API>();
  const update = API.prototype.updateSnapshot;

  test.mock.method(
    API.prototype,
    "updateSnapshot",
    function (this: API, parameters: Parameters<API["updateSnapshot"]>[0]) {
      owners.add(this);

      return update.call(this, parameters);
    },
  );

  return owners;
}
