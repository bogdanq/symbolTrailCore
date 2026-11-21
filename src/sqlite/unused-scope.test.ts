/** Ограничение unused-каталога сохраняет межрепозиторные импорты и точные витрины. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { decl, project } from "../mcp-graph/facts-query/card/fixture.ts";
import {
  openIndex,
  sqlUnusedDecls,
  writeRepo,
  type RepoMaps,
} from "./store.ts";

function maps(graph: ReturnType<typeof project>): RepoMaps {
  return {
    fileMap: graph.fileMap,
    factsMap: graph.factsMap,
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

for (const extension of ["js", "ts"]) {
  it(`ограничивает unused файлами без потери alias, wildcard и cross-repo (${extension})`, (t) => {
    const leaf = `target.${extension}`;
    const barrel = `barrel.${extension}`;
    const legacy = `legacy.${extension}`;
    const testOnly = `test-only.${extension}`;
    const sideEffect = `side-effect.${extension}`;
    const tests = `target.test.${extension}`;
    const bridge = `bridge.${extension}`;

    const outer = decl(
      leaf,
      "outer",
      3,
      { span_start: 40, span_end: 100 },
    );

    const provider = project({
      [leaf]: [
        decl(
          leaf,
          "named",
          1,
          { span_start: 0, span_end: 20 },
        ),
        decl(
          leaf,
          "chosenDefault",
          2,
          { span_start: 20, span_end: 40 },
        ),
        outer,
        decl(
          leaf,
          "nested",
          4,
          {
            span_start: 50,
            span_end: 70,
            parent: outer.symbol,
          },
        ),
      ],
      [barrel]: [],
      [legacy]: [
        decl(
          legacy,
          "legacy",
          1,
        ),
      ],
      [testOnly]: [
        decl(
          testOnly,
          "testOnly",
          1,
        ),
      ],
      [sideEffect]: [
        decl(
          sideEffect,
          "sideOnly",
          1,
        ),
      ],
      [tests]: {
        facts: [
          decl(
            tests,
            "testUsed",
            1,
          ),
          decl(
            tests,
            "testUnused",
            2,
          ),
        ],
        tag: "test",
      },
    });

    provider.fileMap[leaf]!.exports = {
      named: { file: leaf, line: 1, offset: 0 },
      default: { file: leaf, line: 2, offset: 20 },
    };

    // Развёрнутая витрина может ссылаться на объявление без прямого ребра к нему.
    provider.fileMap[barrel]!.exports = {
      named: { file: leaf, line: 1, offset: 0 },
      aliased: { file: leaf, line: 4, offset: 55 },
    };

    const consumer = project({
      [bridge]: {
        facts: [],
        out: [
          {
            to: legacy,
            repo: "provider",
            kind: "reexport",
            specifiers: ["legacy"],
          },
        ],
      },
      [`use.${extension}`]: {
        facts: [],
        out: [
          { to: bridge, kind: "import", specifiers: ["legacy"] },
          { to: barrel, repo: "provider", kind: "import", specifiers: ["*"] },
          {
            to: sideEffect,
            repo: "provider",
            kind: "import",
            specifiers: [],
            sideEffect: true,
          },
        ],
      },
      [`use.test.${extension}`]: {
        facts: [],
        tag: "test",
        out: [
          {
            to: testOnly,
            repo: "provider",
            kind: "import",
            specifiers: ["testOnly"],
          },
          {
            to: tests,
            repo: "provider",
            kind: "import",
            specifiers: ["testUsed"],
          },
        ],
      },
    });

    const db = openIndex(":memory:");
    t.after(() => db.close());

    for (const [name, graph] of [
      ["provider", provider],
      ["consumer", consumer],
    ] as const) {
      writeRepo(
        db,
        name,
        maps(graph),
        { root: `/${name}`, at: "unused-scope" },
      );
    }

    const files = Object.keys(provider.fileMap);

    const all = sqlUnusedDecls(
      db,
      "provider",
      files,
      true,
    );

    assert.deepEqual(all.hits.map((hit) => hit.name).sort(), [
      "chosenDefault",
      "outer",
      "sideOnly",
      "testOnly",
      "testUnused",
    ]);

    assert.deepEqual(all.counts, { prod: 4, test: 1 });

    for (const scope of [[leaf], [legacy], [tests], [leaf, tests]]) {
      const scoped = sqlUnusedDecls(
        db,
        "provider",
        scope,
        true,
      );

      assert.deepEqual(
        scoped.hits,
        all.hits.filter((hit) => scope.includes(hit.file)),
      );
    }

    const production = sqlUnusedDecls(
      db,
      "provider",
      [tests, testOnly],
      false,
    );

    assert.deepEqual(
      production.hits.map((hit) => hit.name),
      ["testOnly"],
    );

    assert.deepEqual(production.counts, { prod: 1, test: 1 });
  });
}
