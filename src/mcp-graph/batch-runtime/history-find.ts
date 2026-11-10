/** Проверка поиска истории через живой stdio-процесс и отдельные CLI-процессы. */
import assert from "node:assert/strict";
import type { SpawnSyncReturns } from "node:child_process";
import { writeRepo, type IndexDb } from "../../sqlite/store.ts";
import { parseMcpCall } from "../cli/parse-call.ts";
import { decl } from "../facts-query/card/fixture.ts";
import { file } from "../facts-query/fixtures.ts";

const HISTORY_SHA = "e".repeat(40);

type CliResult = Pick<SpawnSyncReturns<string>, "status" | "stdout" | "stderr">;

type HistoryRuntime = {
  writer: IndexDb;
  root: string;
  card: (name: string, args: Record<string, unknown>) => Promise<string>;
  cli: (call: string) => CliResult;
};

function writeHistoryRepo(writer: IndexDb, root: string): void {
  const gitFacts = Array.from({ length: 201 }, (_, index) =>
    decl(
      "git-points.js",
      "gitPoint" + index,
      index + 1,
    ),
  );

  writeRepo(
    writer,
    "git-later",
    {
      fileMap: { "git-points.js": file("git-points.js") },
      factsMap: { "git-points.js": { facts: gitFacts } },
      gitMap: {
        commits: {
          [HISTORY_SHA]: {
            author: "later author",
            at: "2026-10-25",
            message: "GRAPH-42 later commit",
          },
        },
        blame: {},
        decl_lines: {},
        sha_points: {
          [HISTORY_SHA]: gitFacts.map((fact) => ({
            file: "git-points.js",
            symbol: fact.symbol,
          })),
        },
      },
      issueMap: {
        issues: {
          "GRAPH-42": {
            id: "GRAPH-42",
            title: "later task",
            status: "",
            url: "",
          },
        },
        commit_issue: { [HISTORY_SHA]: ["GRAPH-42"] },
      },
      chunkMap: { chunks: [] },
    },
    { root, at: "git-find" },
  );
}

function assertCliMatches(result: CliResult, expected: string): void {
  assert.equal(
    result.status,
    0,
    result.stderr,
  );

  assert.equal(result.stdout.trimEnd(), expected);
}

export async function assertHistoryFindRuntime({
  writer,
  root,
  card,
  cli,
}: HistoryRuntime): Promise<void> {
  writeHistoryRepo(writer, root);

  for (const selector of [{ issue: "GRAPH-42" }, { sha: HISTORY_SHA }]) {
    const args = { queries: [{ ...selector, raw: true }] };
    const text = await card("find", args);

    assert.match(text, /^points 201 · 1 files/m);
    assert.match(text, /total 201.*shown 200.*remaining 1/);
    assert.match(text, /later task|later author/);
    const fromCli = cli(JSON.stringify({ name: "find", arguments: args }));

    assertCliMatches(fromCli, text);

    const page = text.split("\n").find((line) => line.startsWith("page "));

    assert.ok(page, text);
    const next = parseMcpCall(page.slice(5));
    assert.ok(!("error" in next));
    const rest = await card(next.tool, next.args);
    const restCli = cli(page.slice(5));

    assert.match(rest, /start 200.*shown 1.*remaining 0.*complete/);

    assertCliMatches(restCli, rest);

    assert.equal(
      await card("find", { queries: [{ ...selector, repo: "fixture" }] }),
      "no-issue",
    );
  }
}
