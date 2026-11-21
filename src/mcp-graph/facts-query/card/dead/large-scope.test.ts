/** Большая область dead сохраняет кандидатов и учитывает использования вне области. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { withSqlGraph } from "../../batch-read/fixture.ts";
import { decl, fact, project, type FileSpec } from "../fixture.ts";

const SQLITE_VARIABLE_LIMIT = 32_766;
const SAFE_SCOPE_SIZE = SQLITE_VARIABLE_LIMIT - 1;
const LARGE_SCOPE_SIZE = 40_000;

it("читает dead на границе SQL-параметров и выше без потери кандидатов", async () => {
  const files: Record<string, FileSpec> = {};

  for (let index = 0; index < SAFE_SCOPE_SIZE; index++) {
    files[`area/boundary/within/${index}.ts`] = { facts: [] };
  }

  for (let index = SQLITE_VARIABLE_LIMIT; index < LARGE_SCOPE_SIZE; index++) {
    files[`area/extra/${index}.ts`] = { facts: [] };
  }

  const first = "area/boundary/within/0.ts";
  const boundary = "area/boundary/overflow.ts";
  const last = `area/extra/${LARGE_SCOPE_SIZE - 2}.ts`;
  const tests = `area/extra/${LARGE_SCOPE_SIZE - 1}.ts`;

  const usedOutside = decl(
    first,
    "usedOutside",
    2,
  );

  files[first] = {
    facts: [
      decl(
        first,
        "firstUnused",
        1,
      ),
      usedOutside,
    ],
  };

  files[boundary] = {
    facts: [
      decl(
        boundary,
        "boundaryUnused",
        1,
      ),
    ],
  };

  files[last] = {
    facts: [
      decl(
        last,
        "lastUnused",
        1,
      ),
    ],
  };

  files[tests] = {
    tag: "test",
    facts: [
      decl(
        tests,
        "testUnused",
        1,
      ),
    ],
  };

  files["outside/consumer.ts"] = {
    facts: [
      fact(
        "outside/consumer.ts",
        "call",
        usedOutside.name,
        1,
        { origin: { file: first, symbol: usedOutside.symbol } },
      ),
    ],
  };

  const graph = project(files);
  graph.repo = "app";
  graph.gitMap = { commits: {}, blame: {}, decl_lines: {}, sha_points: {} };
  graph.issueMap = { issues: {}, commit_issue: {} };
  graph.chunkMap = { chunks: [] };

  await withSqlGraph(graph, async ({ index }) => {
    for (const [src, prod, test] of [
      ["area/boundary/within", SAFE_SCOPE_SIZE, 0],
      ["area/boundary", SQLITE_VARIABLE_LIMIT + 1, 0],
      ["area", LARGE_SCOPE_SIZE + 1, 1],
    ] as const) {
      const text = await runCardTool(
        index,
        "dead",
        { queries: [{ src }] },
      );

      assert.match(text, new RegExp(`dead prod=${prod} test=${test}\\b`));
      assert.match(text, /firstUnused no-usages/);
      assert.doesNotMatch(text, /usedOutside|testUnused/);
    }

    const tail = await runCardTool(
      index,
      "dead",
      { queries: [{ src: "area", more: last }] },
    );

    assert.match(tail, /lastUnused no-usages/);
    assert.match(tail, /dead prod=40001 test=1/);
  });
});
