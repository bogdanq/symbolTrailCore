/** Компактный реестр IPC сохраняет отсутствие подтверждённой библиотечной цели. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { bindLibCards, libCards } from "../../fact-graph/libraries/cards.ts";
import { copyFact } from "../../fact-graph/builder/cache.ts";
import { matchLibCard } from "../../fact-graph/libraries/references.ts";
import type { Fact, LibCard } from "../../fact-graph/model/types.ts";
import { legacySemanticJob, remapJobLibraries } from "./fact-patch.ts";
import { selectJobLibraries } from "./job-libraries.ts";
import { ResolutionMismatchError } from "./library-remap.ts";
import type { SemanticJob } from "./protocol.ts";
import { createResultFold } from "./result-fold.ts";

const cards: LibCard[] = [
  { pkg: "outside", name: "run", symbol: "Left#run()." },
  { pkg: "outside", name: "run", symbol: "Right#run()." },
];

function input(index?: number): SemanticJob {
  const facts: Fact[] = [
    {
      role: "call",
      name: "run",
      symbol: "entry/run/call",
      line: 1,
      targetCandidates: {
        reason: "union",
        complete: false,
        targets: [
          { kind: "library", lib: { pkg: "outside", name: "run", i: index } },
          { kind: "library", lib: { pkg: "outside", name: "run", i: 1 } },
        ],
      },
    },
  ];

  return {
    seq: 0,
    name: "app",
    fileId: "entry.ts",
    facts,
    imports: new Map(),
    ...selectJobLibraries(facts, cards),
    resultPatch: true,
  };
}

for (const index of [undefined, 99]) {
  for (const seeded of [false, true]) {
    it(`preserves an ambiguous reference through compact IPC and folding (${index}, seed=${seeded})`, () => {
      const job = input(index);
      const original = job.facts.map(copyFact);
      const transported = legacySemanticJob(job);
      const targets = transported.facts[0]?.targetCandidates?.targets;
      assert.ok(targets);
      const [unresolved, confirmed] = targets;
      assert.ok(unresolved?.kind === "library");
      assert.ok(confirmed?.kind === "library");
      assert.equal(matchLibCard(transported.libs, unresolved.lib), undefined);
      assert.deepEqual(matchLibCard(transported.libs, confirmed.lib), cards[1]);
      assert.deepEqual(job.facts, original);

      const catalog = { app: { "entry.ts": { facts: original } } };

      if (seeded) bindLibCards(catalog.app, cards);

      const task = {
        seq: 0,
        name: "app",
        fileId: "entry.ts",
        weight: 1,
        payloadBytes: 1,
      };

      const fold = createResultFold(catalog, [task]);

      fold.accept(task, {
        seq: 0,
        facts: transported.facts,
        libs: transported.libs,
        elapsedMs: 0,
      });

      fold.finish();

      assert.equal(
        matchLibCard(libCards(catalog.app), unresolved.lib),
        undefined,
      );

      assert.deepEqual(
        matchLibCard(libCards(catalog.app), confirmed.lib),
        cards[1],
      );
    });
  }
}

it("validates all library remappings before mutating a job", () => {
  const job = input(0);

  job.libRemap = [
    [0, 1, 0],
    [0, 99, 1],
  ];

  const before = job.facts.map(copyFact);

  assert.throws(() => remapJobLibraries(job), ResolutionMismatchError);

  assert.deepEqual(job.facts, before);
});
