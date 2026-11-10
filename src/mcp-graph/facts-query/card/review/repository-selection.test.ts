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

for (const extension of ["js", "ts"]) {
  it(`review requires a repository for an ambiguous relative path (${extension})`, () => {
    const shared = `shared.${extension}`;
    const names = ["alpha", "beta"];

    const sources = Object.fromEntries(
      names.map((repo) => [
        repo,
        {
          [shared]: `export function shared() { return '${repo}-before'; }\n`,
          [`only-${repo}.${extension}`]: `export function unique() { return '${repo}-unique-before'; }\n`,
        },
      ]),
    );

    const files = Object.fromEntries(
      names.flatMap((repo) =>
        Object.entries(sources[repo]!).map(([file, source]) => [
          `${repo}/${file}`,
          source,
        ]),
      ),
    );

    return withFiles(files, async (root, absolute) => {
      const graphs = names.map((repo) => {
        const directory = `${root}/${repo}`;

        commit(directory);

        return { ...graphFromSources(directory, sources[repo]!), repo };
      });

      for (const [file, source] of Object.entries(files)) {
        writeFileSync(absolute[file]!, source.replace("before", "after"));
      }

      const meta = {
        root: `${root}/alpha`,
        roots: names.map((name) => ({ name, path: `${root}/${name}` })),
      };

      const db = openIndex(":memory:");

      try {
        const sql = graphs.map((graph) => {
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
            { root: graph.meta.root, at: "review-repository-selection" },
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

        let ambiguity: string | undefined;

        for (const snapshots of [graphs, sql]) {
          for (const order of [snapshots, [...snapshots].reverse()]) {
            const read = (query: Record<string, unknown>) =>
              runCardTool(
                indexFromMaps(order, meta),
                "review",
                { queries: [query] },
              );

            const unresolved = await read({ files: [shared] });

            assert.match(unresolved, /^invalid-input: files:/);
            assert.match(unresolved, /specify repo or an absolute path/);
            assert.match(unresolved, /repo alpha/);
            assert.match(unresolved, /repo beta/);
            assert.doesNotMatch(unresolved, /diff --git|no-diff/);
            ambiguity ??= unresolved;
            assert.equal(unresolved, ambiguity);

            const partial = await read({
              files: [`only-alpha.${extension}`, shared],
            });

            assert.equal(partial, ambiguity);

            const unknown = await read({ files: [shared], repo: "missing" });

            assert.equal(
              unknown,
              "invalid-input: repo: unknown repository missing",
            );

            assert.doesNotMatch(unknown, /diff --git|source |uses target/);

            const selected = await read({ files: [shared], repo: "alpha" });

            assert.match(selected, /diff --git/);
            assert.match(selected, /alpha-after/);
            assert.doesNotMatch(selected, /beta-after|invalid-input/);

            assert.equal(
              await read({ files: [absolute[`alpha/${shared}`]!] }),
              selected,
            );

            const explicit = await read({
              files: names.map((repo) => absolute[`${repo}/${shared}`]!),
            });

            assert.equal((explicit.match(/^diff --git /gm) ?? []).length, 2);
            assert.match(explicit, /alpha-after/);
            assert.match(explicit, /beta-after/);
            assert.doesNotMatch(explicit, /invalid-input/);

            const unique = await read({
              files: names.map((repo) => `only-${repo}.${extension}`),
            });

            assert.equal((unique.match(/^diff --git /gm) ?? []).length, 2);

            assert.equal(
              await read({ files: [`missing.${extension}`] }),
              `missing.${extension} not-indexed`,
            );
          }
        }
      }

      finally {
        db.close();
      }
    });
  });
}
