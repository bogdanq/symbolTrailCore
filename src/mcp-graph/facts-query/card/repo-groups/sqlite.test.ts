import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import {
  openIndex,
  readFileSkeleton,
  writeRepo,
} from "../../../../sqlite/store";
import { withFiles } from "../fixture.ts";
import { usageGraph, mapGraph } from "./fixture.ts";

it("repository grouping matches SQLite output for usage cards, shape and all map sections", () =>
  withFiles({}, async (root) => {
    const graphs = ["one", "two"].map((repo) => {
      const usage = usageGraph(repo);
      const area = mapGraph(repo);

      return {
        ...usage,
        fileMap: { ...usage.fileMap, ...area.fileMap },
        factsMap: { ...usage.factsMap, ...area.factsMap },
        gitMap: area.gitMap,
      };
    });

    const db = openIndex(`${root}/index.sqlite`);

    try {
      const sqlGraphs = graphs.map((graph) => {
        writeRepo(
          db,
          graph.repo,
          {
            fileMap: graph.fileMap,
            factsMap: graph.factsMap,
            gitMap: graph.gitMap,
            issueMap: { issues: {}, commit_issue: {} },
            chunkMap: { chunks: [] },
          },
          { root: graph.meta.root, at: "t" },
        );

        const sqlGraph = graphFromMaps(
          readFileSkeleton(db, graph.repo),
          {},
          graph.meta,
          { repo: graph.repo },
        );

        return { ...sqlGraph, sql: { db, repo: graph.repo } };
      });

      const maps = indexFromMaps(graphs, { root: "/fixture" });
      const sql = { ...indexFromMaps(sqlGraphs, { root: "/fixture" }), db };

      for (const tool of ["callers", "dead", "shape", "map"] as const) {
        const query =
          tool === "map"
            ? { prefix: "src/area" }
            : tool === "shape"
              ? { name: "foo" }
              : tool === "dead"
                ? { src: "a.js", repo: "one" }
                : { file: "a.js", symbol: "foo", repo: "one" };

        const args = { queries: [query] };

        const actual = await runCardTool(
          sql,
          tool,
          args,
        );

        const expected = await runCardTool(
          maps,
          tool,
          args,
        );

        assert.equal(
          actual,
          expected,
          tool,
        );
      }
    }

    finally {
      db.close();
    }
  }));
