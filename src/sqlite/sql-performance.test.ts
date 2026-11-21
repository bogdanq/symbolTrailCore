/** Регрессии служебных чтений и повторных записей через публичный SQLite API. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  listRepos,
  openIndex,
  readRepo,
  countVectorChunksInRepos,
  readVectorChunks,
  sqlIssueForSha,
  withRepoWriteBatch,
  writeRepo,
  type IndexDb,
  type RepoMaps,
} from "./store.ts";
import { decl, project } from "../mcp-graph/facts-query/card/fixture.ts";
import { observeSql } from "../mcp-graph/facts-query/batch-read/fixture.ts";

function repoMaps(count: number): RepoMaps {
  const declarations = Array.from({ length: count }, (_, index) =>
    decl(
      "a.js",
      `fn${index}`,
      index + 1,
    ),
  );

  const graph = project({ "a.js": declarations });

  return {
    fileMap: graph.fileMap,
    factsMap: graph.factsMap,
    gitMap: {
      commits: {},
      blame: {},
      decl_lines: Object.fromEntries(
        declarations.map((row) => [
          row.symbol,
          {
            symbol: row.symbol,
            file: "a.js",
            line_start: row.line,
            line_end: row.line + 1,
          },
        ]),
      ),
      sha_points: {},
    },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

function observeAnalyses(db: IndexDb): string[] {
  const analyses: string[] = [];
  const exec = db.exec.bind(db);

  db.exec = (sql: string) => {
    if (sql === "ANALYZE fact_data") analyses.push(sql);

    return exec(sql);
  };

  return analyses;
}

function writeCount(db: IndexDb, repo: string, count: number): void {
  writeRepo(
    db,
    repo,
    repoMaps(count),
    { root: `/${repo}`, at: "one" },
  );
}

function analyzedFactCount(db: IndexDb): number {
  const row = db
    .prepare("SELECT stat FROM sqlite_stat1 WHERE idx = 'fact_file_line'")
    .get() as { stat: string };

  return Number(row.stat.split(" ")[0]);
}

it("batches full-write statistics while retaining standalone and nested behavior", async () => {
  const db = openIndex(":memory:");
  const analyses = observeAnalyses(db);

  try {
    writeCount(
      db,
      "standalone",
      3,
    );

    assert.equal(analyses.length, 1);
    assert.equal(analyzedFactCount(db), 3);

    analyses.length = 0;

    await withRepoWriteBatch(db, async () => {
      writeCount(
        db,
        "first",
        2,
      );

      await withRepoWriteBatch(db, () => {
        writeCount(
          db,
          "second",
          4,
        );
      });

      assert.equal(analyses.length, 0);
      assert.equal(readRepo(db, "second")!.factsMap["a.js"]!.facts.length, 4);
    });

    assert.equal(analyses.length, 1);
    assert.equal(analyzedFactCount(db), 9);

    writeCount(
      db,
      "second",
      5,
    );

    assert.equal(analyses.length, 2);
    assert.equal(analyzedFactCount(db), 10);

    await withRepoWriteBatch(db, () => {
      writeRepo(
        db,
        "first",
        repoMaps(2),
        { root: "/first", at: "two" },
        { files: [], edges: [], exports: [], blame: [] },
      );
    });

    assert.equal(analyses.length, 2);
  }

  finally {
    db.close();
  }
});

it("refreshes committed batch statistics on error and ignores rolled-back writes", async () => {
  const db = openIndex(":memory:");
  const analyses = observeAnalyses(db);
  const failure = new Error("batch interrupted");

  try {
    await assert.rejects(
      withRepoWriteBatch(db, () => {
        writeCount(
          db,
          "saved",
          3,
        );

        throw failure;
      }),
      (error) => error === failure,
    );

    assert.equal(analyses.length, 1);
    assert.equal(analyzedFactCount(db), 3);

    const invalid = repoMaps(1);

    invalid.factsMap["a.js"]!.facts[0]!.originResolution = {
      source: "typescript",
      target: "declaration",
    };

    await assert.rejects(
      withRepoWriteBatch(db, () => {
        writeRepo(
          db,
          "rolled-back",
          invalid,
          { root: "/rolled-back", at: "one" },
        );
      }),
      /CHECK constraint failed/,
    );

    assert.equal(analyses.length, 1);
    assert.equal(readRepo(db, "rolled-back"), undefined);

    writeCount(
      db,
      "after-error",
      2,
    );

    assert.equal(analyses.length, 2);
    assert.equal(analyzedFactCount(db), 5);
  }

  finally {
    db.close();
  }
});

it("preserves both batch and analysis errors and releases the batch scope", async () => {
  const db = openIndex(":memory:");
  const exec = db.exec.bind(db);
  const failure = new Error("batch interrupted");
  const analysisFailure = new Error("analysis interrupted");

  db.exec = (sql: string) => {
    if (sql === "ANALYZE fact_data") throw analysisFailure;

    return exec(sql);
  };

  try {
    await assert.rejects(
      withRepoWriteBatch(db, () => {
        writeCount(
          db,
          "saved",
          3,
        );

        throw failure;
      }),
      (error) =>
        error instanceof Error &&
        "cause" in error &&
        error.cause === failure &&
        "analysisError" in error &&
        error.analysisError === analysisFailure,
    );

    db.exec = exec;

    writeCount(
      db,
      "after-error",
      2,
    );

    assert.equal(analyzedFactCount(db), 5);
  }

  finally {
    db.close();
  }
});

it("keeps the first issue link authoritative when its metadata is missing", () => {
  const db = openIndex(":memory:");

  try {
    const maps = repoMaps(0);
    const issue = { id: "APP-2", title: "Known", status: "open", url: "" };

    maps.gitMap.commits = {
      missingFirst: { author: "dev", at: "now", message: "missing first" },
      knownFirst: { author: "dev", at: "now", message: "known first" },
      unlinked: { author: "dev", at: "now", message: "no issue" },
    };

    maps.issueMap = {
      issues: { [issue.id]: issue },
      commit_issue: {
        missingFirst: ["APP-1", issue.id],
        knownFirst: [issue.id, "APP-1"],
      },
    };

    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "one" },
    );

    const scope = { db, repo: "app" };

    assert.equal(sqlIssueForSha(scope, "missingFirst"), undefined);
    assert.deepEqual(sqlIssueForSha(scope, "knownFirst"), issue);
    assert.equal(sqlIssueForSha(scope, "unlinked"), undefined);
  }

  finally {
    db.close();
  }
});

it("counts persisted vectors and filters vector results by allowed files and test tags", () => {
  const db = openIndex(":memory:");

  try {
    const maps = repoMaps(1);
    const symbol = maps.factsMap["a.js"]!.facts[0]!.symbol;

    const embedding = Array.from({ length: 768 }, (_, index) =>
      index === 0 ? 1 : 0,
    );

    const query = Buffer.from(Float32Array.from(embedding).buffer);

    maps.fileMap["a.js"]!.tag = "test";

    maps.chunkMap.chunks = [
      {
        file: "a.js",
        symbol,
        line: 1,
        span_start: 0,
        span_end: 10,
        text: "named",
        embedding,
      },
      {
        file: "a.js",
        line: 1,
        span_start: 0,
        span_end: 10,
        text: "file",
      },
    ];

    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "one" },
    );

    const allow = [{ repo: "app", file: "a.js" }];

    assert.equal(countVectorChunksInRepos(db, ["app"]), 1);
    assert.equal(countVectorChunksInRepos(db, ["missing"]), 0);
    assert.equal(countVectorChunksInRepos(db, []), 0);

    assert.deepEqual(
      readVectorChunks(
        db,
        ["app"],
        query,
        10,
        allow,
        true,
      ),
      [
        {
          repo: "app",
          file: "a.js",
          symbol,
          line: 1,
          text: "named",
          distance: 0,
        },
      ],
    );

    assert.deepEqual(
      readVectorChunks(
        db,
        ["app"],
        query,
        10,
        allow,
        false,
      ),
      [],
    );

    assert.deepEqual(
      readVectorChunks(
        db,
        ["app"],
        query,
        10,
        [],
        true,
      ),
      [],
    );
  }

  finally {
    db.close();
  }
});

it("lists repository links with two reads independent of the repository count", () => {
  const db = openIndex(":memory:");

  try {
    const maps = repoMaps(0);

    for (let index = 0; index < 25; index++) {
      writeRepo(
        db,
        `repo${index}`,
        maps,
        { root: `/repo${index}`, at: "one" },
      );
    }

    const linked = repoMaps(0);

    linked.fileMap["a.js"]!.out = [
      { to: "a.js", repo: "repo1", kind: "import", specifiers: ["one"] },
      { to: "a.js", repo: "repo1", kind: "import", specifiers: ["two"] },
      { to: "a.js", repo: "repo2", kind: "reexport", specifiers: ["*"] },
    ];

    writeRepo(
      db,
      "repo0",
      linked,
      { root: "/repo0", at: "two" },
    );

    const reads = observeSql(db);
    const repos = listRepos(db);

    assert.equal(repos.length, 25);

    assert.deepEqual(repos.find((row) => row.name === "repo0")!.out, [
      { to: "repo1", kind: "import", n: 2 },
      { to: "repo2", kind: "reexport", n: 1 },
    ]);

    assert.equal(reads.length, 2);
  }

  finally {
    db.close();
  }
});

it("writes declaration ranges once when replacement and blame plans overlap", () => {
  const db = openIndex(":memory:");
  const prepare = db.prepare.bind(db);
  let writes = 0;

  db.prepare = ((sql: string) => {
    const statement = prepare(sql);

    if (sql.includes("INSERT INTO decl_line")) {
      const run = statement.run.bind(statement);

      statement.run = (...args: unknown[]) => {
        writes++;

        return run(...args);
      };
    }

    return statement;
  }) as typeof db.prepare;

  try {
    const maps = repoMaps(205);

    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "one" },
    );

    writes = 0;

    for (const range of Object.values(maps.gitMap.decl_lines)) range.line_end++;

    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "two" },
      {
        files: ["a.js", "a.js"],
        resolve: [],
        edges: [],
        exports: [],
        blame: ["a.js", "a.js"],
      },
    );

    assert.equal(writes, 205);

    assert.deepEqual(
      readRepo(db, "app")!.gitMap.decl_lines,
      maps.gitMap.decl_lines,
    );
  }

  finally {
    db.close();
  }
});
