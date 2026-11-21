/** Кандидатные цели сохраняются в IPC, обратном порядке ответов и seed. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildFactsMaps } from "../../fact-graph/builder/build.ts";
import { copyFact } from "../../fact-graph/builder/cache.ts";
import { libCards } from "../../fact-graph/libraries/cards.ts";
import { factLibraryReferences } from "../../fact-graph/libraries/references.ts";
import type { Fact, LibCard } from "../../fact-graph/model/types.ts";
import { captureFactState, createFactsPatch } from "./fact-patch.ts";
import { createResultFold } from "./result-fold.ts";
import { buildFactsMapsInParallel } from "./resolve.ts";

function candidateFact(index: number): Fact {
  return {
    role: "call",
    name: "run",
    symbol: "entry/run/call",
    line: 1,
    targetCandidates: {
      reason: "union",
      complete: true,
      targets: [
        {
          kind: "library",
          lib: { pkg: "outside", name: "run", i: index },
        },
      ],
    },
  };
}

it("captures nested candidate mutations and folds library references in job order", () => {
  const original = candidateFact(0);
  const resolved = copyFact(original);
  const before = captureFactState([resolved]);
  resolved.targetCandidates!.complete = false;

  resolved.targetCandidates!.targets.push({
    kind: "library",
    lib: { pkg: "outside", name: "run", i: 1 },
  });

  assert.equal(original.targetCandidates!.complete, true);
  assert.equal(original.targetCandidates!.targets.length, 1);
  const patch = createFactsPatch([resolved], before);
  assert.equal(patch.changes.length, 1);
  assert.deepEqual(patch.libraries, [0]);

  const cards: LibCard[] = [
    { pkg: "outside", name: "run", version: "1", symbol: "Left#run()." },
    { pkg: "outside", name: "run", version: "2", symbol: "Right#run()." },
  ];

  const catalog = {
    app: {
      "first.ts": { facts: [original] },
      "second.ts": { facts: [candidateFact(0)] },
    },
  };

  const jobs = ["first.ts", "second.ts"].map((fileId, seq) => ({
    seq,
    name: "app",
    fileId,
    weight: 1,
    payloadBytes: 100,
  }));

  const fold = createResultFold(catalog, jobs);

  fold.accept(jobs[1]!, {
    seq: 1,
    facts: [candidateFact(0)],
    libs: [cards[1]!],
    elapsedMs: 0,
  });

  fold.accept(jobs[0]!, { seq: 0, patch, libs: cards, elapsedMs: 0 });
  fold.finish();
  assert.deepEqual(libCards(catalog.app), cards);

  assert.deepEqual(
    factLibraryReferences(catalog.app["first.ts"].facts[0]!).map(
      (ref) => ref.i,
    ),
    [0, 1],
  );

  assert.equal(
    factLibraryReferences(catalog.app["second.ts"].facts[0]!)[0]!.i,
    1,
  );

  assert.equal(original.targetCandidates!.complete, false);
});

for (const extension of ["js", "ts"]) {
  it(`preserves public candidate results across threads, processes and seed (${extension})`, async (test) => {
    const snapshots = candidateSnapshots(test, extension);
    const expected = buildFactsMaps(snapshots);
    const original = structuredClone(expected);

    const cards = libCards(expected.app!).map((card) => ({ ...card }));

    for (const executor of ["threads", "processes"] as const) {
      const actual = await buildFactsMapsInParallel(
        snapshots,
        undefined,
        { jobs: 1, executor, schedule: "files" },
      );

      assert.deepEqual(actual, expected);
      assert.deepEqual(libCards(actual.app!), cards);
    }

    const options = {
      seedFacts: expected,
      resolveOnly: { app: new Set(["quiet.ts"]) },
    };

    const seeded = buildFactsMaps(snapshots, options);

    const threaded = await buildFactsMapsInParallel(
      snapshots,
      options,
      { jobs: 2, executor: "threads", schedule: "files" },
    );

    assert.deepEqual(threaded, seeded);
    assert.deepEqual(libCards(threaded.app!), libCards(seeded.app!));
    assert.deepEqual(expected, original);
    assert.deepEqual(libCards(expected.app!), cards);

    const calls = threaded.app![`entry.${extension}`]!.facts.filter(
      (fact) => fact.role === "call" && fact.targetCandidates,
    );

    assert.equal(calls.length, 2);

    assert.equal(
      calls.every((call) => call.targetCandidates!.targets.length === 2),
      true,
    );
  });
}

function candidateSnapshots(test: TestContext, extension: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "candidate-transports-"));
  test.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const type = 'import("./types").Left | import("./types").Right';
  const annotation = extension === "ts" ? `value: ${type}` : "value";
  const doc = extension === "js" ? `/** @param {${type}} value */\n` : "";

  const files = {
    "types.ts":
      "export interface Left { run(): void }\nexport interface Right { run(): void }",
    [`entry.${extension}`]: `import { create } from "outside";
${doc}export function inspect(${annotation}) { value.run(); }
const item = create();
item.work();`,
    [`other.${extension}`]: `import { create } from "outside";
const other = create();
other.work();`,
    "quiet.ts": "export const quiet = 1;",
    "node_modules/outside/package.json":
      '{"name":"outside","version":"1.2.3","types":"index.d.ts"}',
    "node_modules/outside/index.d.ts": `export interface Left { work(): void }
export interface Right { work(): void }
export function create(): Left | Right;`,
  };

  for (const [file, source] of Object.entries(files)) {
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
