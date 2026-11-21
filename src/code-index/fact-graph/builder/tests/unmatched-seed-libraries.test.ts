/** Seed сохраняет неоднозначность карточек при переносе в новый реестр. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../build.ts";
import { bindLibCards, libCards } from "../../libraries/cards.ts";
import {
  factLibraryReferences,
  matchLibCard,
} from "../../libraries/references.ts";
import type { Fact, FactsMap, LibCard } from "../../model/types.ts";

const CARDS: LibCard[] = [
  { pkg: "outside", name: "run", symbol: "Left#run()." },
  { pkg: "outside", name: "run", symbol: "Right#run()." },
];

function seedWithReference(
  candidate: boolean,
  index: number | undefined,
): FactsMap {
  const lib = {
    pkg: "outside",
    name: "run",
    ...(index == null ? {} : { i: index }),
  };

  const ambiguous: Fact = {
    role: "call",
    name: "run",
    symbol: "entry/run/call",
    line: 1,
  };

  if (candidate) {
    ambiguous.targetCandidates = {
      reason: "union",
      complete: false,
      targets: [{ kind: "library", lib }],
    };
  }

  else ambiguous.lib = lib;

  return {
    "entry.ts": {
      facts: [
        ambiguous,
        {
          role: "call",
          name: "run",
          symbol: "entry/run/confirmed",
          line: 1,
          lib: { pkg: "outside", name: "run", i: 1 },
        },
      ],
    },
  };
}

for (const candidate of [false, true]) {
  for (const index of [undefined, 99]) {
    it(`keeps unmatched seed libraries unresolved (${candidate ? "candidate" : "direct"}, ${index})`, () => {
      withFixture(
        {
          "entry.ts": "export const entry = 1;",
          "quiet.ts": "export const quiet = 1;",
        },
        (root) => {
          const seed = seedWithReference(candidate, index);
          bindLibCards(seed, CARDS);
          const before = structuredClone(seed);
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

          const actual = buildFactsMap(fileMap, {
            seedFacts: seed,
            extractOnly: new Set(["quiet.ts"]),
            deferTypes: true,
          });

          const [unmatched, confirmed] = actual["entry.ts"]?.facts ?? [];
          assert.ok(unmatched);
          assert.ok(confirmed?.lib);
          const [reference] = factLibraryReferences(unmatched);
          assert.ok(reference);
          assert.equal(reference.i, undefined);
          assert.equal(matchLibCard(libCards(actual), reference), undefined);

          assert.equal(
            matchLibCard(libCards(actual), confirmed.lib)?.symbol,
            "Right#run().",
          );

          assert.deepEqual(libCards(actual), CARDS);
          assert.deepEqual(seed, before);
        },
      );
    });
  }
}
