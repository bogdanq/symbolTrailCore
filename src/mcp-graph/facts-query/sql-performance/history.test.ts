/** Пакетное чтение issue и метаданных истории через публичные запросы. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { batchGraph, withSqlGraph } from "../batch-read/fixture.ts";
import { decl } from "../card/fixture.ts";
import { resolvePointsQuery } from "../search/resolve.ts";
import { graphQuery } from "../graph/index.ts";
import { performanceGraph } from "./fixture.ts";

it("reads issue points through one selection regardless of the number of linked commits", async () => {
  const graph = batchGraph();
  const points = Object.values(graph.gitMap!.sha_points)[0]!;

  graph.gitMap!.sha_points = {};
  graph.issueMap!.commit_issue = {};

  for (let index = 0; index < 205; index++) {
    const sha = index.toString(16).padStart(40, "0");

    graph.gitMap!.commits[sha] = {
      author: "author",
      at: "2026-10-27",
      message: "GRAPH-1",
    };

    graph.gitMap!.sha_points[sha] = points.slice(0, 1);
    graph.issueMap!.commit_issue[sha] = ["GRAPH-1"];
  }

  await withSqlGraph(graph, async ({ index, reads }) => {
    const query = { issue: "GRAPH-1" };
    const expected = await resolvePointsQuery(graph, query);

    assert.deepEqual(await resolvePointsQuery(index, query), expected);
    assert.equal(reads.filter((sql) => sql.includes("sha_point")).length, 1);
    assert.ok(reads.length <= 3, `${reads.length} SQL executions`);
  });
});

it("batches all commit metadata before sorting the bounded symbol history", async () => {
  const declaration = decl(
    "a.js",
    "run",
    1,
  );

  const graph = performanceGraph({ "a.js": [declaration] });

  graph.gitMap!.decl_lines[declaration.symbol] = {
    symbol: declaration.symbol,
    file: "a.js",
    line_start: 1,
    line_end: 205,
  };

  graph.gitMap!.blame["a.js"] = Array.from({ length: 205 }, (_, index) => {
    const sha = index.toString(16).padStart(40, "0");

    graph.gitMap!.commits[sha] = {
      author: "author",
      at: `2026-${index.toString().padStart(3, "0")}`,
      message: "history",
    };

    return { start: index + 1, end: index + 1, sha };
  });

  await withSqlGraph(graph, async ({ index, reads }) => {
    const query = { file: "a.js", symbol: "run", include: ["git"] };
    const expected = graphQuery(graph, query);

    assert.deepEqual(graphQuery(index, query), expected);
    assert.equal(expected.git?.history?.length, 40);
    assert.ok(reads.filter((sql) => sql.includes('JOIN "commit"')).length <= 2);
    assert.ok(reads.length <= 10, `${reads.length} SQL executions`);
  });
});
