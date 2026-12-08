/** Независимые известные цели и неоднозначные места для карт и SQL. */
import assert from "node:assert/strict";
import type { Fact, LibCard } from "../../../code-index/fact-graph";
import type { GraphData, LoadedIndex } from "../../types";
import { withLibrarySources } from "./context/library-targets-fixture";

const CANDIDATE_LIBS: LibCard[] = [
  {
    pkg: "parser",
    name: "parse",
    signature: "parse(): void",
    version: "1",
    symbol: "Parser#parse().",
  },
  {
    pkg: "parser",
    name: "parse",
    signature: "parse(): void",
    version: "2",
    symbol: "Other#parse().",
  },
];

const SOURCES = {
  "entry.ts": "function host(value) {\n  value.run();\n  value.parse();\n}\n",
  "targets.ts": "export function first() {}\nexport function second() {}\n",
  "direct.ts": "first();\n",
  "possible.ts": "other.parse();\n",
  "exact.ts": "actual.parse();\n",
};

function stampCandidates(maps: GraphData): void {
  const declarations = maps.factsMap["targets.ts"]!.facts.filter(
    (fact) => fact.role === "decl",
  );

  const indexed = declarations.map((fact) => ({
    kind: "indexed" as const,
    file: "targets.ts",
    symbol: fact.symbol,
    target: "declaration" as const,
  }));

  for (const [file, group] of Object.entries(maps.factsMap)) {
    for (const fact of group.facts) {
      if (fact.role !== "call") continue;

      if (fact.name === "first") {
        fact.origin = { file: "targets.ts", symbol: declarations[0]!.symbol };

        continue;
      }

      if (fact.name === "run") {
        fact.targetCandidates = {
          reason: "union",
          complete: true,
          targets: indexed,
        };

        continue;
      }

      if (fact.name !== "parse") continue;

      if (file === "exact.ts")
        fact.lib = { pkg: "parser", name: "parse", i: 0 };

      else fact.targetCandidates = {
          reason: "union",
          complete: false,
          targets: (file === "entry.ts" ? [0, 1] : [0]).map((i) => ({
            kind: "library",
            lib: { pkg: "parser", name: "parse", i },
          })),
        };
    }
  }
}

export function withCandidateSources(
  run: (maps: GraphData, sql: LoadedIndex) => void | Promise<void>,
  extend?: (maps: GraphData) => void,
  overrides: Record<string, string> = {},
): Promise<void> {
  return withLibrarySources(
    { ...SOURCES, ...overrides },
    run,
    {
      libraries: CANDIDATE_LIBS.map((card) => ({ ...card })),
      setup(maps) {
        stampCandidates(maps);
        extend?.(maps);
      },
    },
  );
}

export function candidateCall(maps: GraphData, name: string): Fact {
  const fact = maps.factsMap["entry.ts"]!.facts.find(
    (item) => item.role === "call" && item.name === name,
  );

  assert.ok(fact);

  return fact;
}
