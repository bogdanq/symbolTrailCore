import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { pathToFileURL } from "node:url";
import { libCards } from "../../../fact-graph/libraries/cards.ts";
import { API } from "../../../ts-runtime/sync.ts";
import { createFileResolver } from "../file-context.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import { runWorkers } from "../worker-pool.ts";
import { assertProcessExited, fixture } from "./file-queue-fixture.ts";

it("kills a native descendant when its executor exits before completing a file", async (test) => {
  if (process.platform === "win32")
    return test.skip("Process-group assertion is POSIX-specific");

  const { directory, context, jobs } = fixture(test, {
    app: { "entry.ts": "export const version = 1;" },
  });

  const pidFile = path.join(directory, "native.pid");
  const entry = path.join(directory, "crash-worker.mjs");

  fs.writeFileSync(
    entry,
    `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
process.on('message', message => {
  if (message.type === 'init') process.send({ type: 'ready' });
  if (message.type === 'job') {
    const native = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    writeFileSync(${JSON.stringify(pidFile)}, String(native.pid));
    process.exit(1);
  }
});`,
  );

  await assert.rejects(
    runWorkers(
      context,
      jobs,
      1,
      { workerURL: pathToFileURL(entry) },
    ),
    /Semantic worker exited before completion: 1/,
  );

  const pid = Number(fs.readFileSync(pidFile, "utf8"));

  await assertProcessExited(pid, "Native child survived its semantic executor");
});

it("closes a native session when TypeScript initialization fails", (test) => {
  const { context, jobs } = fixture(test, {
    app: {
      "entry.ts":
        "export function make() { return { exact() {} }; }\nmake().exact();",
    },
  });

  const close = API.prototype.close;
  let closes = 0;

  test.mock.method(
    API.prototype,
    "updateSnapshot",
    () => {
      throw new Error("TSC initialization failed");
    },
  );

  test.mock.method(
    API.prototype,
    "close",
    function (this: API) {
      closes += 1;

      return close.call(this);
    },
  );

  const resolver = createFileResolver(context, () => {});

  test.after(() => resolver.close());

  assert.throws(
    () => resolver.resolveFile(jobs[0]!),
    /TSC initialization failed/,
  );

  assert.equal(closes, 1);
  resolver.close();
  assert.equal(closes, 1);
});

it("merges library cards deterministically when files from one root finish on different workers", async (test) => {
  const { snapshots } = fixture(test, {
    app: {
      "node_modules/outside/package.json":
        '{"name":"outside","types":"index.d.ts"}',
      "node_modules/outside/index.d.ts":
        "export function external(value: number): number;\nexport function external(value: string): string;",
      ...Object.fromEntries(
        Array.from({ length: 6 }, (_, index) => [
          `file-${index}.ts`,
          `import { external } from "outside";\nexternal(${index});\nexternal("text");`,
        ]),
      ),
    },
  });

  const one = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 1 },
  );

  const many = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 2, schedule: "files" },
  );

  assert.deepEqual(many, one);
  assert.deepEqual(libCards(many.app!), libCards(one.app!));
  assert.equal(libCards(many.app!).length, 3);

  assert.deepEqual(
    libCards(many.app!).filter((card) => card.signature == null),
    [
      {
        pkg: "outside",
        name: "external",
        symbol: "index.d.ts/external().",
      },
    ],
  );

  for (const group of Object.values(many.app!)) {
    const calls = group.facts.filter(
      (fact) => fact.role === "call" && fact.name === "external",
    );

    assert.equal(calls.length, 2);

    assert.match(
      libCards(many.app!)[calls[0]!.lib!.i!]!.signature!,
      /value: number/,
    );

    assert.match(
      libCards(many.app!)[calls[1]!.lib!.i!]!.signature!,
      /value: string/,
    );
  }
});
