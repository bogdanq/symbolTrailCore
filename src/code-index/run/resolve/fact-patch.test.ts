/** Компактный IPC сохраняет удаление полей, точные цели и библиотечные перегрузки. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { buildFactsMaps } from "../../fact-graph/builder/build.ts";
import { prepareFactsMaps } from "../../fact-graph/builder/prepare.ts";
import { bindLibCards, libCards } from "../../fact-graph/libraries/cards.ts";
import type { Fact } from "../../fact-graph/model/types.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { captureFactState, createFactsPatch } from "./fact-patch.ts";
import { contextOf, describeJobs } from "./jobs.ts";
import { createResultFold } from "./result-fold.ts";
import { buildFactsMapsInParallel } from "./resolve.ts";
import { createSemanticWorkerService } from "./worker-service.ts";
import type { SemanticResponse } from "./protocol.ts";

it("applies nested changes, undefined values and deletions without replacing syntax", () => {
  const raw: Fact[] = [
    {
      role: "call",
      name: "run",
      symbol: "entry/run/call",
      line: 2,
      name_start: 12,
      name_end: 15,
      call_start: 12,
      call_end: 19,
      args: ["input"],
      object: "receiver",
      parent: "entry/container/function",
      inFunction: "container",
      jsxAttr: "value",
      signature: "run(input)",
      origin: { file: "base.ts", symbol: "before" },
      binding: { file: "entry.ts", symbol: "local" },
      originResolution: { source: "local", target: "binding" },
      likely: "imported",
      overrides: "candidate",
      lib: { pkg: "outside", name: "run", i: 0 },
    },
  ];

  const resolved = structuredClone(raw);
  const before = captureFactState(resolved);
  resolved[0]!.origin!.symbol = "after";
  resolved[0]!.originResolution!.source = "typescript";
  resolved[0]!.binding = undefined;
  delete resolved[0]!.likely;
  delete resolved[0]!.overrides;
  const patch = createFactsPatch(resolved, before);
  assert.equal(patch.changes.length, 1);
  assert.deepEqual(patch.changes[0]!.unset, ["likely", "overrides"]);

  assert.ok(
    Object.prototype.hasOwnProperty.call(patch.changes[0]!.set!, "binding"),
  );

  assert.equal(patch.changes[0]!.set!.binding, undefined);

  const catalog = { app: { "entry.ts": { facts: raw } } };
  const libs = [{ pkg: "outside", name: "run", signature: "original" }];
  bindLibCards(catalog.app, libs);

  const job = {
    seq: 0,
    name: "app",
    fileId: "entry.ts",
    weight: 1,
    payloadBytes: 100,
  };

  const fold = createResultFold(catalog, [job]);
  fold.accept(job, { seq: 0, patch, libs, elapsedMs: 0 });
  fold.finish();
  assert.equal(catalog.app["entry.ts"].facts, raw);
  assert.deepEqual(raw, resolved);
  assert.equal(Object.prototype.hasOwnProperty.call(raw[0]!, "binding"), true);

  assert.equal(
    Object.prototype.hasOwnProperty.call(raw[0]!, "overrides"),
    false,
  );
});

for (const extension of ["js", "ts"]) {
  it(`returns patches from a real ${extension} semantic worker and preserves the public index`, async (test) => {
    const snapshots = patchSnapshots(test, extension);

    const expected = buildFactsMaps(snapshots);
    const prepared = prepareFactsMaps(snapshots);
    const context = contextOf(snapshots, prepared.catalog);
    const work = describeJobs(snapshots, prepared);
    const folded = createResultFold(prepared.catalog, work.jobs);
    const messages: SemanticResponse[] = [];

    const service = createSemanticWorkerService(
      (message) => messages.push(message),
      () => {},
    );

    test.after(() => service.close());
    service.receive({ type: "init", context: structuredClone(context) });

    assert.ok(
      messages.some(
        (message) => message.type === "ready" && message.factPatches,
      ),
    );

    for (const job of work.jobs) {
      const input = work.materialize(job);
      const before = structuredClone(input.facts);
      assert.equal(input.facts, prepared.catalog.app![job.fileId]!.facts);
      service.receive({ type: "job", job: structuredClone(input) });
      assert.deepEqual(input.facts, before);
      const response = messages[messages.length - 1]!;
      assert.equal(response.type, "done");

      if (response.type !== "done") assert.fail("Missing semantic file result");

      assert.ok(response.result.patch);
      assert.equal("facts" in response.result, false);
      folded.accept(job, response.result);
    }

    folded.finish();
    assert.deepEqual(prepared.catalog, expected);
    assert.deepEqual(libCards(prepared.catalog.app!), libCards(expected.app!));

    const threaded = await buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 2, executor: "threads", schedule: "files" },
    );

    assert.deepEqual(threaded, expected);
    assert.deepEqual(libCards(threaded.app!), libCards(expected.app!));
  });
}

function patchSnapshots(test: TestContext, extension: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-patch-"));
  test.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const sources = {
    [`base.${extension}`]:
      "export class Base { work(value) { return value; } }",
    [`entry.${extension}`]: [
      `import { Base } from './base.${extension}';`,
      "import { external } from 'outside';",
      "class Derived extends Base { work(value) { return value; } absent() {} }",
      "new Derived().work(external(1));",
      'external("text");',
    ].join("\n"),
    "node_modules/outside/package.json":
      '{"name":"outside","types":"index.d.ts"}',
    "node_modules/outside/index.d.ts": [
      "export function external(value: number): number;",
      "export function external(value: string): string;",
    ].join("\n"),
  };

  for (const [file, source] of Object.entries(sources)) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, source);
  }

  const { snapshots } = buildRepoIndex(
    [{ name: "app", path: root }],
    createJavascriptPack,
  );

  return snapshots;
}
