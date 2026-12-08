/** Ключ свойства не переносит контракт на окружающий binding или его вызовы. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { it } from "node:test";
import type { QuerySource } from "../../types";
import type { Fact } from "../../../code-index/fact-graph/index.ts";
import { extractFacts } from "../../../code-index/lang/index.ts";
import { openIndex, writeRepo } from "../../../sqlite/store.ts";
import { contextCard } from "../card/context/index.ts";
import { mapsOf, sqlIndex } from "../card/context/sql-fixture.ts";
import { project, withFiles } from "../card/fixture.ts";
import { queryCallers } from "../graph/callers.ts";

function resolvedSources(absolute: Record<string, string>) {
  const sources = Object.fromEntries(
    Object.entries(absolute).map(([file, absPath]) => [
      file,
      {
        absPath,
        facts: extractFacts(fs.readFileSync(absPath, "utf8"), file).facts,
      },
    ]),
  );

  const declaration = (file: string, name: string): Fact => {
    const source = sources[file];
    assert.ok(source);

    const found = source.facts.find(
      (fact) => fact.role === "decl" && fact.name === name,
    );

    assert.ok(found, `${file}: ${name}`);

    return found;
  };

  const contract = declaration("props.ts", "handler");
  const original = declaration("original.ts", "original");
  const viewSource = sources["view.tsx"];
  assert.ok(viewSource);
  const view = viewSource.facts;

  const bindings = new Map(
    view
      .filter((fact) => fact.role === "decl")
      .map((fact) => [fact.name, fact]),
  );

  for (const fact of view) {
    if (fact.referenceKind === "property-key") {
      fact.origin = { file: "props.ts", symbol: contract.symbol };
      fact.originResolution = { source: "typescript", target: "contract" };

      continue;
    }

    if (fact.name === "imported") {
      fact.origin = { file: "original.ts", symbol: original.symbol };

      continue;
    }

    if (fact.role !== "ref" && fact.role !== "call") continue;

    const binding = bindings.get(fact.name);

    if (binding) fact.origin = { file: "view.tsx", symbol: binding.symbol };
  }

  return sources;
}

function assertSeparateCallers(source: QuerySource): string {
  const query = { file: "props.ts", symbol: "handler" };
  const contractCallers = queryCallers(source, query);

  assert.ok(!("error" in contractCallers));

  assert.deepEqual(
    contractCallers.sites
      .map((site) => site.line)
      .sort((left, right) => (left ?? 0) - (right ?? 0)),
    [3, 6, 9, 10],
  );

  assert.ok(contractCallers.sites.every((site) => site.role === "ref"));

  const card = contextCard(source, { ...query, direction: "incoming" });
  assert.match(card, /^incoming 4 files=1$/m);

  const valueCallers = queryCallers(source, {
    file: "original.ts",
    symbol: "original",
  });

  assert.ok(!("error" in valueCallers));

  assert.ok(
    valueCallers.sites.some(
      (site) =>
        site.file === "view.tsx" &&
        site.line === 11 &&
        site.role === "call" &&
        site.name === "alias",
    ),
  );

  assert.deepEqual(
    valueCallers.sites
      .filter((site) => site.role === "ref" && site.name === "alias")
      .map((site) => site.line)
      .sort((left, right) => (left ?? 0) - (right ?? 0)),
    [9, 10],
  );

  return card;
}

it("keeps property-key contract callers separate from parameter and value aliases", () =>
  withFiles(
    {
      "props.ts": "type Props = { handler: () => void };\n",
      "original.ts": "export function original() {}\n",
      "view.tsx": [
        'import { original as imported } from "./original";',
        "const alias = imported;",
        "function Shorthand({ handler }: Props) {",
        "  handler();",
        "}",
        "function Renamed({ handler: local }: Props) {",
        "  local();",
        "}",
        "const first = <Shorthand handler={alias} />;",
        "const second = <Renamed handler={alias} />;",
        "alias();",
      ].join("\n"),
    },
    (root, absolute) => {
      const sources = resolvedSources(absolute);
      const graph = project(sources, root);
      const db = openIndex(":memory:");

      try {
        writeRepo(
          db,
          "app",
          mapsOf(graph),
          { root, at: "property-keys" },
        );

        const sql = sqlIndex(db, root);
        graph.meta.version = sql.meta.version;
        const cards: string[] = [];

        for (const source of [graph, sql]) {
          cards.push(assertSeparateCallers(source));
        }

        assert.equal(cards[0], cards[1]);
      }

      finally {
        db.close();
      }
    },
  ));
