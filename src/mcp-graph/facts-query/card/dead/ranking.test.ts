import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "../../../../code-index/lang/index.ts";
import {
  openIndex,
  readFileSkeleton,
  writeRepo,
} from "../../../../sqlite/store.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import type { GraphData, QuerySource } from "../../../types.ts";
import { project } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";
import { deadCard, type DeadArgs } from "./index.ts";

function withSql(graphs: GraphData[], run: (sql: QuerySource) => void) {
  const db = openIndex(":memory:");

  try {
    const stored = graphs.map((graph) => {
      const repo = graph.repo ?? "app";

      writeRepo(
        db,
        repo,
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root: graph.meta.root, at: "dead-ranking" },
      );

      const saved = graphFromMaps(
        readFileSkeleton(db, repo),
        {},
        graph.meta,
        { repo: graph.repo },
      );

      saved.sql = { db, repo };

      return saved;
    });

    const sql = indexFromMaps(stored, graphs[0]!.meta);
    sql.db = db;
    sql.dbPath = ":memory:";
    run(sql);
  }

  finally {
    db.close();
  }
}

function catalogNames(text: string): string[] {
  return Array.from(
    text.matchAll(
      /^\s+(?:\S+:)?\d+(?::\d+)?(?:-\d+)?\s+(?:decl\s+)?([\w$]+)/gm,
    ),
    (match) => match[1]!,
  ).filter((name) => name !== "file");
}

function catalogPages(src: QuerySource, args: DeadArgs): string[] {
  const pages: string[] = [];
  let query = args;

  for (;;) {
    assert.ok(pages.length < 30, "Продолжение должно завершиться");

    const text = deadCard(src, query);
    pages.push(text);

    const more = text.match(/^next dead\(.+more: "([^"]+)"/m)?.[1];

    if (!more) return pages;

    query = { ...args, more };
  }
}

for (const extension of ["js", "ts"]) {
  it(`ranks dead declarations within a file before pagination with SQLite parity (${extension})`, () => {
    const typed = extension === "ts";
    const file = `a.${extension}`;

    const code = [
      "const moduleValue = 1;",
      ...(typed ? ["type ModuleType = { contractField: string };"] : []),
      "function laterFunction(unusedParameter) {",
      "  const localValue = 2;",
      ...(typed ? ["  type LocalType = string;"] : []),
      "  function nestedFunction() {}",
      "}",
      "const arrowFunction = (arrowParameter) => {};",
      "class LaterClass {",
      "  field = 3;",
      "  method(methodParameter) {}",
      "}",
    ].join("\n");

    const graph = project({ [file]: extractFacts(code, file).facts });
    graph.meta.version = "dead-ranking";

    const expected = [
      "laterFunction",
      "nestedFunction",
      "arrowFunction",
      "LaterClass",
      "method",
      "moduleValue",
      ...(typed ? ["ModuleType"] : []),
      "localValue",
      ...(typed ? ["LocalType"] : []),
      "field",
      "unusedParameter",
      "arrowParameter",
      "methodParameter",
    ];

    withSql([graph], (sql) => {
      setCardLimits(graph, { DEAD_LIST: 4 });
      setCardLimits(sql, { DEAD_LIST: 4 });

      const memoryPages = catalogPages(graph, { src: file });
      const sqlPages = catalogPages(sql, { src: file });

      assert.deepEqual(sqlPages, memoryPages);

      assert.deepEqual(catalogNames(memoryPages[0]!), expected.slice(0, 3));

      assert.deepEqual(memoryPages.flatMap(catalogNames), expected);

      assert.equal(
        new Set(memoryPages.flatMap(catalogNames)).size,
        expected.length,
      );

      assert.match(
        memoryPages[0]!,
        new RegExp(`dead prod=${expected.length + 1} test=0`),
      );

      assert.doesNotMatch(
        memoryPages[memoryPages.length - 1]!,
        /^selection\b/m,
      );

      assert.doesNotMatch(memoryPages.join("\n"), /contractField/);

      assert.deepEqual(
        catalogNames(deadCard(graph, { src: file, more: "all" })),
        expected,
      );
    });
  });
}

it("preserves repository and file groups while ranking only their declarations", () => {
  const graphs = ["B", "A"].map((repo) => {
    const first = [
      `const ${repo}FirstModule = 1;`,
      `function ${repo}FirstFunction(${repo}FirstParameter) {`,
      `  const ${repo}FirstLocal = 2;`,
      "}",
    ].join("\n");

    const last = [
      `const ${repo}LastModule = 1;`,
      `function ${repo}LastFunction() {}`,
    ].join("\n");

    const graph = project({
      "z.js": extractFacts(last, "z.js").facts,
      "a.js": extractFacts(first, "a.js").facts,
    });

    graph.repo = repo;
    graph.meta.version = "dead-ranking";

    return graph;
  });

  const memory = indexFromMaps(graphs, graphs[0]!.meta);

  withSql(graphs, (sql) => {
    const text = deadCard(memory, { src: "." });

    assert.equal(deadCard(sql, { src: "." }), text);

    assert.deepEqual(
      text
        .split("\n")
        .filter((line) => /^(?:repo A|repo B| [az]\.js|  decl)$/.test(line)),
      [
        "repo A",
        " a.js",
        "  decl",
        " z.js",
        "  decl",
        "repo B",
        " a.js",
        "  decl",
        " z.js",
        "  decl",
      ],
    );

    assert.deepEqual(
      catalogNames(text),
      ["A", "B"].flatMap((repo) => [
        `${repo}FirstFunction`,
        `${repo}FirstModule`,
        `${repo}FirstLocal`,
        `${repo}FirstParameter`,
        `${repo}LastFunction`,
        `${repo}LastModule`,
      ]),
    );

    for (const src of [memory, sql]) {
      assert.deepEqual(
        catalogNames(deadCard(src, { repo: "B", src: "a.js" })),
        ["BFirstFunction", "BFirstModule", "BFirstLocal", "BFirstParameter"],
      );

      assert.deepEqual(
        catalogNames(deadCard(src, { repo: "B", src: ".", more: "z.js" })),
        ["BLastFunction", "BLastModule"],
      );
    }
  });
});
