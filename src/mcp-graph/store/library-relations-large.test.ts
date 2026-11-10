/** Размер корректной SQL-выборки не ограничивается числом аргументов JS-вызова. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../code-index/fact-graph";
import { openIndex, writeRepo } from "../../sqlite/store";
import { graphFromMaps } from "../load";
import { mapsOf, sqlIndex } from "../facts-query/card/callers/sql-fixture";
import { factsByLibrary } from "./index";

it("reads a library result larger than the JavaScript argument limit", (t) => {
  const count = 150_000;
  const card = { pkg: "external", name: "run" };

  const facts: Fact[] = Array.from({ length: count }, (_, index) => ({
    role: "call",
    name: "run",
    symbol: `entry.ts//${index}/run/call`,
    line: index + 1,
    lib: { ...card, i: 0 },
  }));

  const graph = graphFromMaps(
    {
      "entry.ts": {
        id: "entry.ts",
        absPath: "/app/entry.ts",
        in: [],
        out: [],
        exports: {},
      },
    },
    { "entry.ts": { facts } },
    { root: "/app" },
    { repo: "app", libs: [card] },
  );

  const db = openIndex(":memory:");
  t.after(() => db.close());

  writeRepo(
    db,
    "app",
    { ...mapsOf(graph), libs: [card] },
    { root: "/app", at: "large-library" },
  );

  const rows = factsByLibrary(sqlIndex(db, "/app"), card);

  assert.equal(rows.length, count);
  assert.equal(rows[0]?.fact.symbol, facts[0]?.symbol);
  assert.equal(rows[count - 1]?.fact.symbol, facts[count - 1]?.symbol);
});
