import assert from "node:assert/strict";
import childProcess, {
  type ChildProcess,
  type ForkOptions,
} from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { createIndexer } from "./indexer.ts";
import { parseIndexerMessage } from "./worker/protocol.ts";

it("rejects an exclusion outside the root in an indexer message", () => {
  const message = {
    run: { world: "app", roots: [{ path: "app", exclude: ["../skip.ts"] }] },
    rebuild: false,
  };

  assert.throws(
    () => parseIndexerMessage(message),
    /exclude entries must be relative paths inside the root/,
  );
});

for (const scenario of [
  { flags: [], blame: false, vectors: false },
  { flags: ["--blame"], blame: true, vectors: false },
  { flags: ["--vectors"], blame: false, vectors: true },
  { flags: ["--blame", "--vectors"], blame: true, vectors: true },
]) {
  it(
    `forwards opt-in flags to a real watch indexing child (${scenario.flags.join(" ") || "defaults"})`,
    { timeout: 10000 },
    async (test) => {
      const { directory, previousArgv, children, worker } =
        watchFlagsFixture(test);

      const fork = childProcess.fork;
      const messages: unknown[] = [];
      const requests: string[][] = [];

      test.mock.method(
        childProcess,
        "fork",
        (
          modulePath: string | URL,
          args: readonly string[] = [],
          options: ForkOptions = {},
        ) => {
          assert.ok(String(modulePath).endsWith("/watch/worker.ts"));
          requests.push([...args]);

          const child = fork(
            worker,
            args,
            options,
          );

          children.push(child);
          child.on("message", (message: unknown) => messages.push(message));

          return child;
        },
      );

      syncBuiltinESMExports();
      process.argv = [...previousArgv.slice(0, 2), ...scenario.flags];
      const run = { world: "app", roots: [{ name: "app", path: directory }] };
      const changedPaths = [path.join(directory, "entry.ts")];
      const indexer = createIndexer({ mode: "isolated" });

      await indexer.run(
        run,
        true,
        changedPaths,
        () => false,
      );

      assert.deepEqual(requests, [
        [
          ...(scenario.vectors ? ["--vectors"] : []),
          ...(scenario.blame ? ["--blame"] : []),
        ],
      ]);

      assert.deepEqual(messages, [
        {
          blame: scenario.blame,
          vectors: scenario.vectors,
          request: { run, rebuild: true, changedPaths },
        },
      ]);
    },
  );
}

function watchFlagsFixture(test: TestContext) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "watch-options-"));

  const previousArgv = process.argv;
  const previousPersistent = process.env.FILEGRAPH_PERSISTENT_TS;
  process.env.FILEGRAPH_PERSISTENT_TS = "0";
  const children: ChildProcess[] = [];

  test.after(() => {
    process.argv = previousArgv;

    if (previousPersistent === undefined)
      delete process.env.FILEGRAPH_PERSISTENT_TS;

    else process.env.FILEGRAPH_PERSISTENT_TS = previousPersistent;

    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
    }

    test.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const argsUrl = pathToFileURL(path.resolve("src/cli/args.ts")).href;
  const worker = path.join(directory, "watch-options.mjs");

  fs.writeFileSync(
    worker,
    [
      `import { wantBlame, wantVectors } from ${JSON.stringify(argsUrl)};`,
      'process.once("message", (request) => {',
      "  process.send({ blame: wantBlame(), vectors: wantVectors(), request }, () => process.disconnect());",
      "});",
    ].join("\n"),
  );

  return { directory, previousArgv, children, worker };
}
