/** Независимые снимки истории для одинаковых проверок карт и SQLite. */
import {
  type IndexDb,
  openIndex,
  readFileSkeleton,
  writeRepo,
} from "../../../../../sqlite/store.ts";
import { graphFromMaps, indexFromMaps } from "../../../../load.ts";
import type { GraphData, LoadedIndex } from "../../../../types.ts";
import { decl, project } from "../../fixture.ts";

export const SHARED_SHA = "a".repeat(40);
export const SECOND_SHA = "b".repeat(40);

function historyGraph(repo: string): GraphData {
  const empty = repo === "first";

  const graph = project(
    empty
      ? {}
      : {
          "a.js": [
            decl(
              "a.js",
              "foo",
              1,
            ),
          ],
          "b.js": [
            decl(
              "b.js",
              "bar",
              1,
            ),
          ],
        },
    "/" + repo,
  );

  const shared = [
    { file: "a.js", symbol: "a.js///foo/function" },
    { file: "b.js", symbol: "b.js///bar/function" },
  ];

  graph.repo = repo;
  graph.meta.version = "multi-repo-find";

  graph.gitMap = {
    commits: empty
      ? {}
      : {
          [SHARED_SHA]: {
            author: repo + " author",
            at: "2026-10-25",
            message: "shared commit",
          },
        },
    blame: {},
    decl_lines: {},
    sha_points: empty ? {} : { [SHARED_SHA]: shared },
  };

  graph.issueMap = {
    issues: empty
      ? {}
      : {
          "GRAPH-12": {
            id: "GRAPH-12",
            title: repo + " task",
            status: "",
            url: "",
          },
        },
    commit_issue: empty ? {} : { [SHARED_SHA]: ["GRAPH-12"] },
  };

  if (repo === "two") {
    graph.gitMap.commits[SECOND_SHA] = {
      author: "second author",
      at: "2026-10-25",
      message: "second commit",
    };

    graph.gitMap.sha_points[SECOND_SHA] = [shared[0]!];
    graph.issueMap.commit_issue[SECOND_SHA] = ["GRAPH-20", "GRAPH-12"];

    graph.issueMap.issues["GRAPH-20"] = {
      id: "GRAPH-20",
      title: "second task",
      status: "",
      url: "",
    };
  }

  return graph;
}

function sqlGraph(db: IndexDb, graph: GraphData): GraphData {
  const repo = graph.repo!;

  writeRepo(
    db,
    repo,
    {
      fileMap: graph.fileMap,
      factsMap: graph.factsMap,
      gitMap: graph.gitMap!,
      issueMap: graph.issueMap!,
      chunkMap: { chunks: [] },
    },
    { root: graph.meta.root, at: "multi-repo-find" },
  );

  const sql = graphFromMaps(
    readFileSkeleton(db, repo),
    {},
    graph.meta,
    { repo },
  );

  sql.sql = { db, repo };

  return sql;
}

export async function withHistoryIndexes(
  run: (index: LoadedIndex) => Promise<void>,
): Promise<void> {
  const graphs = ["first", "one", "two"].map(historyGraph);
  const index = indexFromMaps(graphs, { root: "/project" });
  const db = openIndex(":memory:");

  try {
    const sqlIndex = indexFromMaps(
      graphs.map((graph) => sqlGraph(db, graph)),
      index.meta,
    );

    sqlIndex.db = db;
    sqlIndex.dbPath = ":memory:";
    await run(index);
    await run(sqlIndex);
  }

  finally {
    db.close();
  }
}
