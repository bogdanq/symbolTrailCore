/** Связи группируют перегрузки подтверждённого symbol, сохраняя старые подписи без symbol. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact, LibCard } from "../code-index/fact-graph";
import {
  openIndex,
  readLibs,
  sqlFactsByCandidate,
  sqlFactsByLibrary,
  writeRepo,
} from "./store";
import {
  CANDIDATE_FILE,
  CANDIDATE_META,
  candidateMaps,
} from "./target-candidates.support";

const generic: LibCard = {
  pkg: "outside",
  name: "parse",
  version: "1",
  symbol: "index.d.ts/Parser#parse().",
};

const libraries: LibCard[] = [
  generic,
  { ...generic, signature: "parse(value: string): string" },
  { ...generic, signature: "parse(value: number): number" },
  { ...generic, symbol: "index.d.ts/OtherParser#parse()." },
  { ...generic, version: "2" },
  { ...generic, pkg: "other" },
  { ...generic, name: "other" },
  { pkg: "outside", name: "legacy", signature: "parse(value: string): string" },
  { pkg: "outside", name: "legacy", signature: "parse(value: number): number" },
  {
    pkg: "outside",
    name: "empty",
    symbol: "",
    signature: "parse(value: string): string",
  },
  {
    pkg: "outside",
    name: "empty",
    symbol: "",
    signature: "parse(value: number): number",
  },
];

function libraryMaps() {
  const maps = candidateMaps();
  maps.libs = libraries;

  maps.factsMap[CANDIDATE_FILE] = {
    facts: libraries.flatMap((card, i): Fact[] => {
      const lib = { pkg: card.pkg, name: card.name, i };

      const direct: Fact = {
        role: "call",
        name: card.name,
        symbol: `entry/direct/${i}`,
        line: i * 2 + 1,
        lib,
      };

      const possible: Fact = {
        role: "call",
        name: card.name,
        symbol: `entry/possible/${i}`,
        line: i * 2 + 2,
        targetCandidates: {
          reason: "union",
          complete: false,
          targets: [{ kind: "library", lib }],
        },
      };

      return [direct, possible];
    }),
  };

  return maps;
}

it("находит generic и выбранные перегрузки одной библиотечной цели в обе стороны", () => {
  const db = openIndex(":memory:");

  try {
    writeRepo(
      db,
      "app",
      libraryMaps(),
      CANDIDATE_META,
    );

    for (const card of libraries.slice(0, 3)) {
      assert.deepEqual(
        sqlFactsByLibrary(
          db,
          card,
          ["app"],
        ).map((row) => row.fact.line),
        [1, 3, 5],
      );

      assert.deepEqual(
        sqlFactsByCandidate(
          db,
          { kind: "library", card },
          ["app"],
        ).map((row) => row.fact.line),
        [2, 4, 6],
      );
    }

    assert.deepEqual(readLibs(db, "app"), libraries);
  }

  finally {
    db.close();
  }
});

it("различает package/version/symbol/name и старые подписи без подтверждённого symbol", () => {
  const db = openIndex(":memory:");

  try {
    writeRepo(
      db,
      "app",
      libraryMaps(),
      CANDIDATE_META,
    );

    for (const [index, card] of libraries.entries()) {
      if (index < 3) continue;

      assert.deepEqual(
        sqlFactsByLibrary(
          db,
          card,
          ["app"],
        ).map((row) => row.fact.line),
        [index * 2 + 1],
      );

      assert.deepEqual(
        sqlFactsByCandidate(
          db,
          { kind: "library", card },
          ["app"],
        ).map((row) => row.fact.line),
        [index * 2 + 2],
      );
    }

    assert.deepEqual(
      sqlFactsByLibrary(
        db,
        generic,
        ["other"],
      ),
      [],
    );

    assert.deepEqual(
      sqlFactsByCandidate(
        db,
        { kind: "library", card: generic },
        [],
      ),
      [],
    );
  }

  finally {
    db.close();
  }
});
