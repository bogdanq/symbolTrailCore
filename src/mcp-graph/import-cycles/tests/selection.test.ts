import assert from "node:assert/strict";
import { it } from "node:test";
import { file } from "../../facts-query/fixtures.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import { completeCycles } from "./delivery.ts";

it("cycles selects every matching file component without merging equal names across repositories", async () => {
  const first = graphFromMaps(
    {
      "shared.js": file("shared.js", {
        out: [
          { to: "a.js", repo: "b", kind: "import", specifiers: [], line: 1 },
        ],
      }),
      "b.js": file("b.js", {
        out: [
          {
            to: "shared.js",
            repo: "b",
            kind: "import",
            specifiers: [],
            line: 1,
          },
        ],
      }),
      "sink.js": file("sink.js"),
    },
    {},
    { root: "/fixture/a" },
    { repo: "a" },
  );

  const second = graphFromMaps(
    {
      "shared.js": file("shared.js", {
        out: [
          { to: "b.js", repo: "a", kind: "import", specifiers: [], line: 1 },
        ],
      }),
      "a.js": file("a.js", {
        out: [
          {
            to: "shared.js",
            repo: "a",
            kind: "import",
            specifiers: [],
            line: 1,
          },
        ],
      }),
    },
    {},
    { root: "/fixture/b" },
    { repo: "b" },
  );

  const source = indexFromMaps([first, second], { root: "/fixture" });

  assert.equal(
    (await completeCycles(source, { file: "shared.js" })).text,
    [
      "cycles 4",
      "repo a",
      " b.js:1 → shared.js repo b",
      "",
      " shared.js:1 → a.js repo b",
      "",
      "repo b",
      " a.js:1 → shared.js repo a",
      "",
      " shared.js:1 → b.js repo a",
    ].join("\n"),
  );

  assert.equal(
    (await completeCycles(source, { file: "a.js" })).text,
    [
      "cycles 2",
      "repo a",
      " shared.js:1 → a.js repo b",
      "",
      "repo b",
      " a.js:1 → shared.js repo a",
    ].join("\n"),
  );

  assert.equal(
    (await completeCycles(source, { file: "sink.js" })).text,
    "cycles 0",
  );

  assert.match(
    (await completeCycles(source, { file: "missing.js" })).text,
    /Файл не найден: missing\.js/,
  );
});

it("cycles keeps repository self-loops and components separate from outgoing sinks", async () => {
  const source = indexFromMaps([], {
    root: "/fixture",
    roots: [
      {
        name: "a",
        path: "/fixture/a",
        out: [
          { to: "a", kind: "import", n: 1 },
          { to: "b", kind: "import", n: 1 },
          { to: "sink", kind: "import", n: 1 },
          { to: "external", kind: "import", n: 1 },
        ],
      },
      {
        name: "b",
        path: "/fixture/b",
        out: [{ to: "c", kind: "import", n: 1 }],
      },
      {
        name: "c",
        path: "/fixture/c",
        out: [{ to: "b", kind: "import", n: 1 }],
      },
      { name: "sink", path: "/fixture/sink" },
      { name: "isolated", path: "/fixture/isolated" },
    ],
  });

  assert.equal(
    (await completeCycles(source, { scope: "repo" })).text,
    ["cycles repo 3", " a → a", " b → c", " c → b"].join("\n"),
  );
});
