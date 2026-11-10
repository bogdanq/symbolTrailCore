/** Детерминированные карты, текущие исходники и Git для эталонов карточек. */
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { graphFromMaps, indexFromMaps } from "../load.ts";
import type { GraphData, LoadedIndex } from "../types.ts";
import { fixtureDeclaration, fixtureMaps } from "./fixture-graph.ts";
import { fixtureSources } from "./fixture-sources.ts";

export const WORLD = "card-compatibility-world-v1";
export const VERSION = "card-compatibility-publication-v1";
export const SHA = "a".repeat(40);

function git(root: string, args: string[]): void {
  execFileSync(
    "git",
    args,
    {
      cwd: root,
      stdio: "ignore",
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z",
        GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z",
      },
    },
  );
}

function commitSources(root: string): void {
  git(root, ["init", "--initial-branch=fixture"]);
  git(root, ["config", "core.autocrlf", "false"]);
  git(root, ["config", "core.filemode", "false"]);
  git(root, ["config", "color.ui", "false"]);
  git(root, ["add", "."]);

  git(root, [
    "-c",
    "user.name=fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-m",
    "fixture",
  ]);
}

function graph(root: string, repo: string): GraphData {
  const code = fixtureSources(repo);

  const { files, facts, declarations } = fixtureMaps(
    root,
    repo,
    code,
  );

  commitSources(root);

  const result = graphFromMaps(
    files,
    facts,
    {
      root,
      world: WORLD,
      version: VERSION,
    },
    {
      repo,
      libs: [
        {
          pkg: "tree-sitter",
          name: "childForFieldName",
          signature: "childForFieldName(name: string): Node | null",
        },
      ],
    },
  );

  result.gitMap = fixtureGitMap(code, declarations);

  result.issueMap = {
    issues: {
      "GRAPH-12": {
        id: "GRAPH-12",
        title: "Card fixture",
        status: "done",
        url: "fixture://GRAPH-12",
      },
    },
    commit_issue: { [SHA]: ["GRAPH-12"] },
  };

  writeFileSync(
    join(root, "area/api.js"),
    code["area/api.js"]!.replace("value + 1", "value + 2").replace(
      "helper(value);",
      "helper(value + 1);",
    ),
  );

  unlinkSync(join(root, "unavailable.js"));

  return result;
}

function fixtureGitMap(
  code: Record<string, string>,
  declarations: ReturnType<typeof fixtureMaps>["declarations"],
): GraphData["gitMap"] {
  const target = fixtureDeclaration(declarations, "target");

  return {
    commits: {
      [SHA]: {
        author: "fixture",
        at: "2000-01-01",
        message: "GRAPH-12 fixture",
      },
    },
    blame: Object.fromEntries(
      Object.keys(code).map((file) => [
        file,
        [{ start: 1, end: code[file]!.split("\n").length, sha: SHA }],
      ]),
    ),
    decl_lines: {},
    sha_points: {
      [SHA]: [
        { file: target.file, symbol: target.fact.symbol },
        {
          file: "area/bulk.js",
          symbol: fixtureDeclaration(declarations, "entry0").fact.symbol,
        },
      ],
    },
  };
}

export async function withFixture<T>(
  run: (index: LoadedIndex) => Promise<T>,
): Promise<T> {
  const root = mkdtempSync(join(tmpdir(), "card-compatibility-"));

  try {
    const roots = ["alpha", "beta"].map((repo) => ({
      name: repo,
      path: join(root, repo),
      out: [
        {
          to: repo === "alpha" ? "beta" : "alpha",
          kind: "import" as const,
          n: 1,
        },
      ],
    }));

    for (const repo of roots) mkdirSync(repo.path, { recursive: true });

    const graphs = roots.map((repo) => graph(repo.path, repo.name));

    const index = indexFromMaps(graphs, {
      root,
      world: WORLD,
      version: VERSION,
      roots,
    });

    return await run(index);
  }

  finally {
    rmSync(root, { recursive: true, force: true });
  }
}
