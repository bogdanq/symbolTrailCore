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

for (const explicitOrigin of [false, true]) {
  it(`review keeps a propagated callable's repository identity (${explicitOrigin ? "explicit" : "local"} origin)`, () => {
    const sources = {
      app: {
        "types.ts": "export type Payload = {\n  value: number;\n};\n",
      },
      alpha: {
        "service.ts": "function deliver(value: string) {\n  return value;\n}\n",
      },
      beta: {
        "service.ts":
          "// Сервис использует общий контракт.\n\nfunction deliver(value: Payload) {\n  return value;\n}\n",
        "consumer.ts": "function consume() {\n  return deliver();\n}\n",
      },
    };

    const files = Object.fromEntries(
      Object.entries(sources).flatMap(([repo, entries]) =>
        Object.entries(entries).map(([file, source]) => [
          `${repo}/${file}`,
          source,
        ]),
      ),
    );

    return withFiles(files, async (root, absolute) => {
      commit(root);

      const graphs = Object.entries(sources).map(([repo, entries]) => ({
        ...graphFromSources(`${root}/${repo}`, entries),
        repo,
      }));

      const beta = graphs.find((graph) => graph.repo === "beta")!;

      const usage = beta.factsMap["service.ts"]!.facts.find(
        (fact) => fact.role === "type" && fact.name === "Payload",
      )!;

      usage.origin = {
        file: "types.ts",
        symbol: "types.ts///Payload/type",
        repo: "app",
      };

      if (explicitOrigin) {
        const call = beta.factsMap["consumer.ts"]!.facts.find(
          (fact) => fact.role === "call",
        )!;

        call.origin!.repo = "beta";
      }

      writeFileSync(
        absolute["app/types.ts"]!,
        sources.app["types.ts"].replace("number", "string"),
      );

      const db = openIndex(":memory:");

      try {
        const sqlGraphs = graphs.map((graph) => {
          writeRepo(
            db,
            graph.repo,
            {
              fileMap: graph.fileMap,
              factsMap: graph.factsMap,
              gitMap: {
                commits: {},
                blame: {},
                decl_lines: {},
                sha_points: {},
              },
              issueMap: { issues: {}, commit_issue: {} },
              chunkMap: { chunks: [] },
            },
            { root: graph.meta.root, at: "review-propagated-target" },
          );

          return {
            ...graphFromMaps(
              readFileSkeleton(db, graph.repo),
              {},
              graph.meta,
              { repo: graph.repo },
            ),
            sql: { db, repo: graph.repo },
          };
        });

        for (const snapshots of [graphs, sqlGraphs]) {
          for (const order of [snapshots, [...snapshots].reverse()]) {
            const index = indexFromMaps(order, { root });

            if (snapshots === sqlGraphs) index.db = db;

            const text = await runCardTool(
              index,
              "review",
              { queries: [{ files: ["types.ts"], repo: "app" }] },
            );

            assert.match(text, /\nrepo beta\n/);

            const section = text.slice(
              text.indexOf("\nrepo beta\n") + "\nrepo beta\n".length,
            );

            assert.match(section, /^ deliver service\.ts:3:/m);
            assert.match(text, /consumer\.ts:2:/);
            assert.doesNotMatch(text, /deliver service\.ts:1:|\nrepo alpha\n/);
          }
        }
      }

      finally {
        db.close();
      }
    });
  });
}
