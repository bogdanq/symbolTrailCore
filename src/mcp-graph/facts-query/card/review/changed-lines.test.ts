import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { it } from "node:test";
import {
  openIndex,
  readFileSkeleton,
  writeRepo,
} from "../../../../sqlite/store.ts";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import { graphFromSources } from "../../../prepared-delivery/fixture.ts";
import { withFiles } from "../fixture.ts";
import { commit } from "./tests/fixture.ts";

const following = "\nfunction untouched() {\n  return 2;\n}\n";
const outside = "function consume() {\n  selected();\n  untouched();\n}\n";

for (const extension of ["js", "ts"]) {
  for (const scenario of [
    {
      name: "removed statement in the rebuilt function",
      before: "function selected() {\n  audit();\n  return 1;\n}\n",
      after: "function selected() {\n  return 1;\n}\n",
    },
    {
      name: "an added increment whose diff starts with three plus signs",
      before: "function selected() {\n  return counter;\n}\n",
      after: "function selected() {\n++counter;\n  return counter;\n}\n",
    },
    {
      name: "a removed decrement whose diff starts with three minus signs",
      before: "function selected() {\n--counter;\n  return counter;\n}\n",
      after: "function selected() {\n  return counter;\n}\n",
    },
    {
      name: "the whole declaration is removed before an untouched function",
      before: "function selected() {\n  return 1;\n}\n",
      after: "",
    },
  ]) {
    it(`review reports callers after ${scenario.name} (${extension})`, () => {
      const target = `target.${extension}`;
      const caller = `outside.${extension}`;
      const before = scenario.before + following;
      const after = scenario.after + following;

      return withFiles(
        { [target]: before, [caller]: outside },
        async (root, absolute) => {
          commit(root);
          writeFileSync(absolute[target]!, after);
          const sources = { [target]: after, [caller]: outside };
          const graph = graphFromSources(root, sources);

          const gitMap = {
            commits: {},
            blame: {},
            decl_lines: Object.fromEntries(
              graph.factsMap[target]!.facts.filter(
                (fact) => fact.role === "decl",
              ).map((fact) => [
                fact.symbol,
                {
                  symbol: fact.symbol,
                  file: target,
                  line_start: fact.line,
                  line_end: after.slice(0, fact.span_end).split("\n").length,
                },
              ]),
            ),
            sha_points: {},
          };

          graph.gitMap = gitMap;
          const db = openIndex(":memory:");

          try {
            writeRepo(
              db,
              "app",
              {
                fileMap: graph.fileMap,
                factsMap: graph.factsMap,
                gitMap,
                issueMap: { issues: {}, commit_issue: {} },
                chunkMap: { chunks: [] },
              },
              { root, at: "review-deleted-lines" },
            );

            const sql = graphFromMaps(
              readFileSkeleton(db, "app"),
              {},
              graph.meta,
            );

            sql.sql = { db, repo: "app" };
            const index = indexFromMaps([sql], graph.meta);

            index.db = db;
            index.dbPath = ":memory:";

            for (const source of [graph, index]) {
              const text = await runCardTool(
                source,
                "review",
                { queries: [{ files: [target] }] },
              );

              assert.match(text, /^diff --git /);

              assert.match(
                text,
                /selected  target\.(?:js|ts):1(?:[:\s]|$)/,
                `${source === graph ? "maps" : "SQLite"}\n${text}`,
              );

              assert.match(text, /outside\.(?:js|ts):2:/);
              assert.doesNotMatch(text, /untouched  target\./);
            }
          }

          finally {
            db.close();
          }
        },
      );
    });
  }
}
