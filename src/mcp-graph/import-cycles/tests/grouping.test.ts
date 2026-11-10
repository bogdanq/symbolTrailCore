import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../dispatch.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import { file } from "../../facts-query/fixtures.ts";

it("cycles packs repeated target coordinates while retaining every directed edge", async () => {
  const graph = graphFromMaps(
    {
      "a.js": file("a.js", {
        out: [
          { to: "b.js", kind: "import", specifiers: ["x"], line: 1 },
          { to: "b.js", kind: "reexport", specifiers: ["y"], line: 3 },
          { to: "c.js", kind: "import", specifiers: ["z"], line: 4 },
        ],
      }),
      "b.js": file("b.js", {
        out: [{ to: "a.js", kind: "import", specifiers: ["x"], line: 7 }],
      }),
      "c.js": file("c.js", {
        out: [{ to: "a.js", kind: "import", specifiers: ["x"], line: 9 }],
      }),
    },
    {
      "a.js": { facts: [] },
      "b.js": { facts: [] },
      "c.js": { facts: [] },
    },
    { root: "/fixture" },
  );

  const text = await runCardTool(
    graph,
    "cycles",
    { queries: [{}] },
  );

  assert.match(text, /^cycles 5\n/);
  assert.match(text, /a\.js\n    → b\.js\n      1 3\n    4 → c\.js/);
  assert.match(text, /b\.js:7 → a\.js/);
  assert.match(text, /c\.js:9 → a\.js/);
  assert.doesNotMatch(text, /(?:page|open) /);
});

it("cycles keeps equal target file names in different repositories separate", async () => {
  const meta = {
    root: "/fixture",
    roots: [
      {
        name: "web",
        path: "/web",
        out: [
          { to: "ui", kind: "import" as const, n: 1 },
          { to: "mobile", kind: "import" as const, n: 1 },
        ],
      },
      {
        name: "ui",
        path: "/ui",
        out: [{ to: "web", kind: "import" as const, n: 1 }],
      },
      {
        name: "mobile",
        path: "/mobile",
        out: [{ to: "web", kind: "import" as const, n: 1 }],
      },
    ],
  };

  const web = graphFromMaps(
    {
      "a.js": file("a.js", {
        out: [
          { to: "b.js", repo: "ui", specifiers: [], kind: "import", line: 1 },
          { to: "b.js", repo: "ui", specifiers: [], kind: "reexport", line: 3 },
          {
            to: "b.js",
            repo: "mobile",
            specifiers: [],
            kind: "import",
            line: 5,
          },
          {
            to: "b.js",
            repo: "mobile",
            specifiers: [],
            kind: "reexport",
            line: 7,
          },
        ],
      }),
    },
    { "a.js": { facts: [] } },
    meta,
    { repo: "web" },
  );

  const others = ["ui", "mobile"].map((repo) =>
    graphFromMaps(
      {
        "b.js": file("b.js", {
          out: [
            {
              to: "a.js",
              repo: "web",
              specifiers: [],
              kind: "import",
              line: 9,
            },
          ],
        }),
      },
      { "b.js": { facts: [] } },
      meta,
      { repo },
    ),
  );

  const index = indexFromMaps([web, ...others], meta);

  const text = await runCardTool(
    index,
    "cycles",
    { queries: [{}] },
  );

  assert.match(text, /^cycles 6\n/);
  assert.match(text, /repo ui\n      → b\.js\n        1 3/);
  assert.match(text, /repo mobile\n      → b\.js\n        5 7/);

  const repos = await runCardTool(
    index,
    "cycles",
    { queries: [{ scope: "repo" }] },
  );

  assert.match(repos, /^cycles repo 4\n/);
  assert.match(repos, /web → ui/);
  assert.match(repos, /web → mobile/);
  assert.match(repos, /ui → web/);
  assert.match(repos, /mobile → web/);
});
