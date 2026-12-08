/** Перегрузки известной внешней декларации остаются одной целью обратных связей. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { LibCard } from "../../../code-index/fact-graph";
import { parseMcpCall } from "../../cli/parse-call";
import type { GraphData } from "../../types";
import { contextCard } from "./context/index.ts";
import type { ContextArgs } from "./context/args";
import { withLibrarySources } from "./context/library-targets-fixture";

const LIBRARIES: LibCard[] = [
  { pkg: "parser", name: "parse", version: "1", symbol: "Parser#parse()." },
  {
    pkg: "parser",
    name: "parse",
    version: "1",
    symbol: "Parser#parse().",
    signature: "parse(value: number): void",
  },
  {
    pkg: "parser",
    name: "parse",
    version: "1",
    symbol: "Parser#parse().",
    signature: "parse(value: string): void",
  },
];

const SOURCES = {
  "entry.ts": 'generic.parse();\nfirst.parse(1);\nsecond.parse("x");\n',
  "overloads.ts": 'first.parse(1);\nsecond.parse("x");\n',
};

function stampTargets(maps: GraphData): void {
  for (const group of Object.values(maps.factsMap)) {
    for (const fact of group.facts) {
      if (fact.role !== "call" || fact.name !== "parse") continue;

      const lib = {
        pkg: "parser",
        name: "parse",
        i: fact.object === "generic" ? 0 : fact.object === "first" ? 1 : 2,
      };

      if (fact.object === "generic")
        fact.targetCandidates = {
          reason: "union",
          complete: false,
          targets: [{ kind: "library", lib }],
        };

      else fact.lib = lib;
    }
  }
}

function firstOpen(text: string): ContextArgs {
  const line = text
    .split("\n")
    .find((row) => row.trimStart().startsWith("open context("));

  assert.ok(line, text);
  const parsed = parseMcpCall(line.trim().slice(5));
  assert.ok(!("error" in parsed));
  const query = (parsed.args.queries as ContextArgs[])[0];
  assert.ok(query);

  return query;
}

it("shares confirmed and possible incoming links across signature cards in maps and SQLite", async () => {
  await withLibrarySources(
    SOURCES,
    (maps, sql) => {
      const choices = contextCard(maps, {
        direction: "incoming",
        file: "entry.ts",
        symbol: "parse",
        line: 1,
      });

      const candidate = firstOpen(choices);
      const exact = { file: "entry.ts", symbol: "parse", line: 2 };

      for (const query of [candidate, exact]) {
        const text = contextCard(maps, { ...query, direction: "incoming" });

        assert.equal(
          contextCard(sql, { ...query, direction: "incoming" }),
          text,
        );

        assert.match(text, /incoming 2 files=1/);
        assert.match(text, /possible incoming 1/);
        assert.match(text, /^ entry\.ts:1:9 call generic\.parse · union/m);
      }
    },
    { libraries: LIBRARIES, setup: stampTargets },
  );
});

it("selects one known library declaration across overload calls without requiring a line", async () => {
  await withLibrarySources(
    SOURCES,
    (maps, sql) => {
      const query = { file: "overloads.ts", symbol: "parse" };
      const text = contextCard(maps, { ...query, direction: "incoming" });
      assert.equal(contextCard(sql, { ...query, direction: "incoming" }), text);
      assert.match(text, /incoming 2 files=1/);
      assert.doesNotMatch(text, /Несколько целей/);
    },
    { libraries: LIBRARIES, setup: stampTargets },
  );
});

it("keeps a saved candidate when only its known declaration's signature changes", async () => {
  await withLibrarySources(
    SOURCES,
    (maps) => {
      const choices = contextCard(maps, {
        direction: "incoming",
        file: "entry.ts",
        symbol: "parse",
        line: 1,
      });

      const query = firstOpen(choices);
      const library = maps.libs?.[0];
      assert.ok(library);
      library.signature = "parse(value: number): void";
      const text = contextCard(maps, { ...query, direction: "incoming" });
      assert.doesNotMatch(text, /Candidate selection changed/);
      assert.match(text, /incoming 2 files=1/);
    },
    {
      libraries: LIBRARIES.map((card) => ({ ...card })),
      setup: stampTargets,
    },
  );
});
