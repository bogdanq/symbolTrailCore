import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import {
  openIndex,
  readFileSkeleton,
  writeRepo,
} from "../../../../sqlite/store.ts";
import { project, withFiles } from "../fixture.ts";
import { repoHeaders } from "../repo-groups/fixture.ts";

for (const extension of ["js", "ts"]) {
  it(`map counts local test imports in both directions (${extension})`, () =>
    withFiles({}, async (root) => {
      const production = `src/area/production.${extension}`;
      const test = `src/area/inside.test.${extension}`;

      const graph = {
        ...project(
          {
            [production]: {
              facts: [],
              in: [
                {
                  from: `tests/incoming.test.${extension}`,
                  kind: "import",
                  specifiers: [],
                },
              ],
              out: [
                {
                  to: `tests/target.test.${extension}`,
                  kind: "import",
                  specifiers: [],
                },
              ],
            },
            [test]: {
              facts: [],
              tag: "test",
              in: [
                {
                  from: `outside/uses-test.${extension}`,
                  kind: "import",
                  specifiers: [],
                },
              ],
              out: [
                {
                  to: `outside/from-test.${extension}`,
                  kind: "import",
                  specifiers: [],
                },
              ],
            },
            [`tests/incoming.test.${extension}`]: {
              facts: [],
              tag: "test",
              out: [{ to: production, kind: "import", specifiers: [] }],
            },
            [`tests/target.test.${extension}`]: { facts: [], tag: "test" },
            [`outside/uses-test.${extension}`]: {
              facts: [],
              out: [{ to: test, kind: "import", specifiers: [] }],
            },
            [`outside/from-test.${extension}`]: [],
          },
          root,
        ),
        repo: "app",
        gitMap: {
          commits: {
            aaa: { author: "t", at: "2026-11-06", message: "fixture" },
          },
          blame: {
            [production]: [{ start: 1, end: 1, sha: "aaa" }],
            [test]: [{ start: 1, end: 1, sha: "aaa" }],
          },
          decl_lines: {},
          sha_points: {},
        },
      };

      const db = openIndex(":memory:");

      try {
        writeRepo(
          db,
          "app",
          {
            fileMap: graph.fileMap,
            factsMap: graph.factsMap,
            gitMap: graph.gitMap,
            issueMap: { issues: {}, commit_issue: {} },
            chunkMap: { chunks: [] },
          },
          { root, at: "test-neighbors" },
        );

        const sql = {
          ...graphFromMaps(
            readFileSkeleton(db, "app"),
            {},
            graph.meta,
            { repo: "app" },
          ),
          sql: { db, repo: "app" },
        };

        const cards = await Promise.all(
          [graph, sql].map((source) =>
            runCardTool(
              source,
              "map",
              { queries: [{ prefix: "src/area", repo: "app" }] },
            ),
          ),
        );

        assert.equal(cards[0], cards[1]);

        for (const card of cards) {
          assert.match(card, /neighbors 4 of 4/);
          assert.match(card, /← tests\s+1/);
          assert.match(card, /→ tests\s+1/);
          assert.match(card, /← outside\s+1/);
          assert.match(card, /→ outside\s+1/);
          assert.match(card, /hotspot 1 of 1/);
          assert.doesNotMatch(card, /inside\.test/);
        }
      }

      finally {
        db.close();
      }
    }));
}

it("map groups foreign neighbors by their repository without applying local path filters", async () => {
  const one = {
    ...project({
      "src/area/a.js": {
        facts: [],
        in: [
          {
            from: "shared.js",
            repo: "two",
            kind: "import",
            specifiers: ["target"],
          },
        ],
        out: [
          {
            to: "src/area/a.js",
            repo: "two",
            kind: "import",
            specifiers: ["target"],
          },
          {
            to: "src/area/local.js",
            kind: "import",
            specifiers: ["local"],
          },
        ],
      },
      "src/area/local.js": [],
      "shared.js": { facts: [], tag: "test" },
    }),
    repo: "one",
  };

  const two = {
    ...project({ "src/area/a.js": [], "shared.js": [] }),
    repo: "two",
  };

  const index = indexFromMaps([one, two], { root: "/fixture" });

  for (const repo of [undefined, "one"]) {
    const text = await runCardTool(
      index,
      "map",
      { queries: [{ prefix: "src/area", ...(repo ? { repo } : {}) }] },
    );

    assert.equal(
      repoHeaders(text, "two"),
      1,
      text,
    );

    const foreign = text.slice(text.indexOf("\ntwo\n"));

    assert.match(foreign, /neighbors 2 of 2/);
    assert.match(foreign, /← shared\.js\s+1/);
    assert.match(foreign, /→ src\/area\s+1/);
    assert.doesNotMatch(text, /local\.js/);

    assert.match(
      text,
      /selection "neighbors" · total 2 · start 0 · shown 2 · remaining 0 · complete/,
    );
  }
});

it("map keeps inherited repository sections before foreign neighbors when there are no doors", async () => {
  const one = {
    ...project({
      "src/area/a.js": {
        facts: [],
        out: [
          {
            to: "outside/a.js",
            repo: "two",
            kind: "import",
            specifiers: [],
          },
        ],
      },
    }),
    repo: "one",
    gitMap: {
      commits: { aaa: { author: "t", at: "2026-01-01", message: "fixture" } },
      blame: { "src/area/a.js": [{ start: 1, end: 1, sha: "aaa" }] },
      decl_lines: {},
      sha_points: {},
    },
  };

  const two = {
    ...project({ "outside/a.js": [] }),
    repo: "two",
  };

  const text = await runCardTool(
    indexFromMaps([one, two], { root: "/fixture" }),
    "map",
    { queries: [{ prefix: "src/area", repo: "one" }] },
  );

  assert.match(text, /^map src\/area  repo one\n/);

  assert.equal(
    repoHeaders(text, "one"),
    0,
    text,
  );

  assert.equal(
    repoHeaders(text, "two"),
    1,
    text,
  );

  assert.match(
    text,
    /\nhotspot 1 of 1\n  src\/area\/a\.js\s+1 sha\n\ntwo\n  neighbors 1 of 1\n    → outside\s+1/,
  );
});
