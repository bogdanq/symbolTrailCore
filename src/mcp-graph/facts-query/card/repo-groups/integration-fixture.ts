import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { buildFactsMaps } from "../../../../code-index/fact-graph/index.ts";
import { buildRepoIndex } from "../../../../code-index/file-graph/repo/index.ts";
import { createJavascriptPack } from "../../../../code-index/lang/index.ts";
import {
  openIndex,
  readFileSkeleton,
  writeRepo,
} from "../../../../sqlite/store.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import type { GraphData, LoadedIndex } from "../../../types.ts";
import { withFiles } from "../fixture.ts";
import { commit } from "../review/tests/fixture.ts";

export type IntegrationFixture = {
  maps: LoadedIndex;
  sql: LoadedIndex;
  names: string[];
  extension: "js" | "ts";
};

function sources(
  repo: string,
  extension: string,
  padding: number,
): Record<string, string> {
  const target = repo === "alpha" ? `./target.${extension}` : "alpha/target";

  return {
    "package.json": JSON.stringify({
      name: repo,
      type: "module",
      exports: { "./target": `./src/target.${extension}` },
    }),
    [`src/target.${extension}`]: [
      "export function target(value = 0) { return value + 1; }",
      "export function unused() { return 0; }",
      "",
    ].join("\n"),
    [`src/local.${extension}`]: "export function local() { return 0; }\n",
    [`src/host.${extension}`]: [
      `import { target } from "${target}";`,
      `import { local } from "./local.${extension}";`,
      "export function host() {",
      "  target();",
      "  target(1);",
      `  local();${padding ? ` // ${"x".repeat(padding)}` : ""}`,
      "}",
      "",
    ].join("\n"),
    [`src/read.${extension}`]: [
      `import { target } from "${target}";`,
      "export const callback = target;",
      "",
    ].join("\n"),
    [`src/host.test.${extension}`]: [
      `import { target } from "${target}";`,
      "target();",
      "",
    ].join("\n"),
    [`src/cycle-a.${extension}`]: `import "./cycle-b.${extension}";\n`,
    [`src/cycle-b.${extension}`]: `import "./cycle-a.${extension}";\n`,
    [`empty.${extension}`]: "// Пустая область для проверки карточек.\n",
  };
}

function sqlGraphs(
  graphs: GraphData[],
  db: ReturnType<typeof openIndex>,
  names: string[],
) {
  for (const [index, graph] of graphs.entries()) {
    const repo = names[index]!;

    writeRepo(
      db,
      repo,
      {
        fileMap: graph.fileMap,
        factsMap: graph.factsMap,
        gitMap: graph.gitMap!,
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
      },
      { root: graph.meta.root, at: "grouping-integration" },
    );
  }

  return graphs.map((graph, index) => {
    const repo = names[index]!;

    return {
      ...graphFromMaps(
        readFileSkeleton(db, repo),
        {},
        graph.meta,
        names.length > 1 ? { repo } : {},
      ),
      sql: { db, repo },
    };
  });
}

/** Настоящие Git-репозитории проходят общий индексатор до публичного MCP-входа. */
export function withIntegrationFixture(
  extension: "js" | "ts",
  count: number,
  run: (fixture: IntegrationFixture) => Promise<void>,
  padding = 0,
): Promise<void> {
  const names = ["alpha", "beta", "gamma"].slice(0, count);

  const files = Object.fromEntries(
    names.flatMap((repo) =>
      Object.entries(
        sources(
          repo,
          extension,
          padding,
        ),
      ).map(([file, code]) => [`${repo}/${file}`, code]),
    ),
  );

  return withFiles(files, async (root) => {
    const roots = names.map((name) => ({ name, path: `${root}/${name}` }));

    for (const repo of roots) commit(repo.path);

    const built = buildRepoIndex(roots, createJavascriptPack);
    const facts = buildFactsMaps(built.snapshots);

    const graphs = built.snapshots.map((snapshot) => {
      const sha = execFileSync(
        "git",
        ["rev-parse", "HEAD"],
        { cwd: snapshot.path, encoding: "utf8" },
      ).trim();

      const file = `src/target.${extension}`;

      return graphFromMaps(
        snapshot.fileMap,
        facts[snapshot.name]!,
        { root: snapshot.path, version: "grouping-integration" },
        {
          ...(count > 1 ? { repo: snapshot.name } : {}),
          gitMap: {
            commits: {
              [sha]: { author: "t", at: "2026-11-06", message: "fixture" },
            },
            blame: { [file]: [{ start: 1, end: 2, sha }] },
            decl_lines: {},
            sha_points: {},
          },
        },
      );
    });

    for (const repo of roots) {
      const file = `${repo.path}/src/target.${extension}`;
      const before = readFileSync(file, "utf8");

      writeFileSync(file, before.replace("value + 1", "value + 2"));
    }

    const db = openIndex(":memory:");

    try {
      const maps = indexFromMaps(graphs, built.meta);

      const sql = {
        ...indexFromMaps(
          sqlGraphs(
            graphs,
            db,
            names,
          ),
          built.meta,
        ),
        db,
      };

      await run({ maps, sql, names, extension });
    }

    finally {
      db.close();
    }
  });
}
