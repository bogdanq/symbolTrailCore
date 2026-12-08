/** Паритет карт и SQL: библиотечные цели не смешивают перегрузки и скрытые снимки. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact, LibCard } from "../../code-index/fact-graph/index.ts";
import { openIndex, writeRepo } from "../../sqlite/store.ts";
import { graphFromMaps, indexFromMaps } from "../load.ts";
import type { DeclRow, GraphData, QuerySource } from "../types.ts";
import { mapsOf, sqlIndex } from "../facts-query/card/context/sql-fixture.ts";
import { factsByLibrary } from "./index.ts";

const CARDS: [LibCard, LibCard, LibCard, LibCard] = [
  { pkg: "external", name: "shared", signature: "shared(number)" },
  { pkg: "external", name: "shared", signature: "shared(string)" },
  { pkg: "other", name: "shared", signature: "shared(number)" },
  { pkg: "external", name: "shared" },
];

function libraryGraph(repo: string): GraphData {
  const entries = [
    ["call", 0],
    ["call", 0],
    ["ref", 0],
    ["type", 0],
    ["decl", 0],
    ["decl", 0],
    ["call", undefined],
    ["call", 1],
    ["call", 2],
    ["ref", 3],
  ] as const;

  const facts: Fact[] = entries.map(([role, index], offset) => {
    const card = CARDS[index ?? 0];
    assert.ok(card);

    return {
      role,
      name: "local",
      symbol: `a.ts//${offset < 2 ? 0 : offset}/local/${role}`,
      line: offset + 1,
      lib: {
        pkg: card.pkg,
        name: card.name,
        ...(index != null ? { i: index } : {}),
      },
      ...(role === "decl" ? { declKind: "variable" } : {}),
      ...(offset === 4
        ? { importBinding: { source: "external", importedName: "shared" } }
        : {}),
    };
  });

  return graphFromMaps(
    {
      "a.ts": {
        id: "a.ts",
        absPath: `/${repo}/a.ts`,
        in: [],
        out: [],
        exports: {},
      },
    },
    { "a.ts": { facts } },
    { root: `/${repo}` },
    { repo, libs: CARDS },
  );
}

function sites(rows: DeclRow[]) {
  return rows.map((row) => ({
    repo: row.repo,
    file: row.file,
    line: row.fact.line,
    role: row.fact.role,
    name: row.fact.name,
  }));
}

function assertExactLibraryTargets(source: QuerySource): void {
  assert.deepEqual(
    factsByLibrary(source, CARDS[0]).map((row) => row.fact.line),
    [1, 2, 3, 4, 5, 1, 2, 3, 4, 5],
  );

  assert.deepEqual(
    factsByLibrary(
      source,
      CARDS[0],
      "other",
    ).map((row) => row.repo),
    ["other", "other", "other", "other", "other"],
  );

  for (const [card, line] of [
    [CARDS[1], 8],
    [CARDS[2], 9],
    [CARDS[3], 10],
  ] as const) {
    assert.deepEqual(
      factsByLibrary(source, card).map((row) => row.fact.line),
      [line, line],
    );
  }

  assert.deepEqual(
    factsByLibrary(
      source,
      CARDS[0],
      "hidden",
    ),
    [],
  );
}

it("keeps exact library targets scoped to loaded repositories in maps and SQLite", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const graphs = [libraryGraph("app"), libraryGraph("other")];

  for (const graph of [...graphs, libraryGraph("hidden")]) {
    assert.ok(graph.repo);

    writeRepo(
      db,
      graph.repo,
      { ...mapsOf(graph), libs: graph.libs },
      { root: graph.meta.root, at: "test" },
    );
  }

  const sql = sqlIndex(
    db,
    "/",
    ["app", "other"],
  );

  const maps = indexFromMaps(graphs, sql.meta);

  for (const source of [maps, sql]) {
    assertExactLibraryTargets(source);
  }

  for (const card of CARDS) {
    assert.deepEqual(
      sites(factsByLibrary(maps, card)),
      sites(factsByLibrary(sql, card)),
    );
  }

  const firstMap = graphs[0];
  const firstSql = sql.graphs[0];
  assert.ok(firstMap && firstSql);
  const singleSources: QuerySource[] = [firstMap, firstSql];

  for (const source of singleSources) {
    const rows = factsByLibrary(
      source,
      CARDS[0],
      "app",
    );

    assert.equal(rows.length, 5);
    assert.ok(rows.every((row) => row.repo == null));
  }
});
