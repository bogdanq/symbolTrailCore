import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapCard } from "./index.ts";
import { setCardLimits } from "../shared/limits.ts";
import { runCardTool } from "../../../dispatch.ts";
import { chunk, file, sample } from "../../fixtures.ts";
import { graphFromMaps } from "../../../load.ts";
import type { FactsMap } from "../../../../code-index/fact-graph/index.ts";
import type { FileMap } from "../../../types.ts";

const FOO = "src/auth/verify.ts///foo/function";
const BAZ = "src/auth/hash.ts///baz/function";

function authArea() {
  const fileMap: FileMap = {
    "src/auth/verify.ts": file("src/auth/verify.ts", {
      exports: { foo: { file: "src/auth/verify.ts", line: 15 } },
      in: [
        { from: "src/api/a.ts", kind: "import", specifiers: ["foo"], line: 1 },
        { from: "src/app.ts", kind: "import", specifiers: ["foo"], line: 1 },
      ],
      out: [{ to: "src/db/q.ts", kind: "import", specifiers: ["q"], line: 2 }],
    }),
    "src/auth/index.ts": file("src/auth/index.ts", {
      exports: { foo: { file: "src/auth/verify.ts", line: 15 } },
      out: [
        { to: "src/auth/verify.ts", kind: "reexport", specifiers: ["foo"] },
      ],
    }),
    "src/auth/hash.ts": file("src/auth/hash.ts", {
      exports: { baz: { file: "src/auth/hash.ts", line: 4 } },
    }),
    "src/auth/use.ts": file("src/auth/use.ts"),
    "src/auth/foo.test.ts": file("src/auth/foo.test.ts", { tag: "test" }),
    "src/api/a.ts": file("src/api/a.ts", {
      out: [{ to: "src/auth/verify.ts", kind: "import", specifiers: ["foo"] }],
    }),
    "src/app.ts": file("src/app.ts", {
      out: [{ to: "src/auth/verify.ts", kind: "import", specifiers: ["foo"] }],
    }),
    "src/db/q.ts": file("src/db/q.ts"),
  };

  const factsMap: FactsMap = {
    "src/auth/verify.ts": {
      facts: [
        {
          role: "decl",
          name: "foo",
          symbol: FOO,
          line: 15,
          declKind: "function",
        },
      ],
    },
    "src/auth/hash.ts": {
      facts: [
        {
          role: "decl",
          name: "baz",
          symbol: BAZ,
          line: 4,
          declKind: "function",
        },
        {
          role: "call",
          name: "foo",
          symbol: "src/auth/hash.ts///foo/call",
          line: 6,
          origin: { file: "src/auth/verify.ts", symbol: FOO },
        },
      ],
    },
    "src/auth/use.ts": {
      facts: [
        {
          role: "call",
          name: "foo",
          symbol: "src/auth/use.ts///foo/call",
          line: 2,
          origin: { file: "src/auth/verify.ts", symbol: FOO },
        },
        {
          role: "call",
          name: "baz",
          symbol: "src/auth/use.ts///baz/call",
          line: 3,
          origin: { file: "src/auth/hash.ts", symbol: BAZ },
        },
      ],
    },
    "src/auth/foo.test.ts": {
      facts: [
        {
          role: "call",
          name: "foo",
          symbol: "src/auth/foo.test.ts///foo/call",
          line: 2,
          origin: { file: "src/auth/index.ts", symbol: FOO },
        },
      ],
    },
    "src/api/a.ts": {
      facts: [
        {
          role: "call",
          name: "foo",
          symbol: "src/api/a.ts///foo/call",
          line: 4,
          origin: { file: "src/auth/index.ts", symbol: FOO },
        },
      ],
    },
  };

  return graphFromMaps(
    fileMap,
    factsMap,
    { root: "/proj" },
    { repo: "web" },
  );
}

describe("card map", () => {
  it("external call doors the decl file, not the barrel", async () => {
    const text = await mapCard(authArea(), { prefix: "src/auth", repo: "web" });

    assert.equal(
      text
        .split("\n")
        .filter((line) => !line.startsWith("selection "))
        .join("\n"),
      [
        "map src/auth repo web",
        "",
        "repo web",
        " doors 1 of 1",
        "  foo src/auth/verify.ts:15 fanIn=1",
        "",
        " neighbors 3 of 3",
        "  ← src/api 1",
        "  ← src/app.ts 1",
        "  → src/db 1",
        "",
        " inside 2 of 2",
        "  foo src/auth/verify.ts:15 fanIn=2",
        "",
        "  baz src/auth/hash.ts:4 fanIn=1",
        "",
        'open context({ queries: [{ file: "src/auth/verify.ts", symbol: "foo", repo: "web", direction: "incoming" }] })',
      ].join("\n"),
    );
  });

  it("anonymous door next includes the decl line", async () => {
    const g = graphFromMaps(
      {
        "src/a/a.js": file("src/a/a.js", {
          exports: { anonymous: { file: "src/a/a.js", line: 12 } },
        }),
        "src/b.js": file("src/b.js"),
      },
      {
        "src/a/a.js": {
          facts: [
            {
              role: "decl",
              name: "anonymous",
              symbol: "src/a/a.js///anonymous/function",
              line: 12,
              declKind: "function",
            },
          ],
        },
        "src/b.js": {
          facts: [
            {
              role: "call",
              name: "anonymous",
              symbol: "src/b.js///anonymous/call",
              line: 2,
              origin: {
                file: "src/a/a.js",
                symbol: "src/a/a.js///anonymous/function",
              },
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const text = await mapCard(g, { prefix: "src/a" });

    assert.ok(
      text.includes(
        'open context({ queries: [{ file: "src/a/a.js", symbol: "anonymous", line: 12, direction: "incoming" }] })',
      ),
      text,
    );
  });

  it("two anonymous decls keep their own door and inside row", async () => {
    const early = "src/a/a.js/early/anonymous/function";
    const late = "src/a/a.js/late/anonymous/function";

    const call = (symbol: string, line: number, parent: string) => ({
      role: "call" as const,
      name: "anonymous",
      symbol,
      line,
      origin: { file: "src/a/a.js", symbol: parent },
    });

    const g = graphFromMaps(
      {
        "src/a/a.js": file("src/a/a.js"),
        "src/a/c.js": file("src/a/c.js"),
        "src/b.js": file("src/b.js"),
      },
      {
        "src/a/a.js": {
          facts: [
            {
              role: "decl",
              name: "anonymous",
              symbol: early,
              line: 12,
              declKind: "function",
            },
            {
              role: "decl",
              name: "anonymous",
              symbol: late,
              line: 40,
              declKind: "function",
            },
          ],
        },
        "src/a/c.js": {
          facts: [
            call(
              "src/a/c.js///anonymous/call1",
              2,
              early,
            ),
            call(
              "src/a/c.js///anonymous/call2",
              3,
              early,
            ),
            call(
              "src/a/c.js///anonymous/call3",
              4,
              late,
            ),
          ],
        },
        "src/b.js": {
          facts: [
            call(
              "src/b.js///anonymous/call1",
              2,
              early,
            ),
            call(
              "src/b.js///anonymous/call2",
              3,
              early,
            ),
            call(
              "src/b.js///anonymous/call3",
              4,
              late,
            ),
          ],
        },
      },
      { root: "/proj" },
    );

    const text = await mapCard(g, { prefix: "src/a" });

    assert.equal(
      text
        .split("\n")
        .filter((line) => !line.startsWith("selection "))
        .join("\n"),
      [
        "map src/a",
        "",
        "doors 2 of 2",
        " src/a/a.js",
        "  12 anonymous fanIn=2",
        "  40 anonymous fanIn=1",
        "",
        "inside 2 of 2",
        " src/a/a.js",
        "  12 anonymous fanIn=2",
        "  40 anonymous fanIn=1",
        "",
        'open context({ queries: [{ file: "src/a/a.js", symbol: "anonymous", line: 12, direction: "incoming" }] })',
      ].join("\n"),
      text,
    );
  });

  it("hotspot counts distinct sha; no git map leaves the section out", async () => {
    const base = authArea();
    assert.equal(base.gitMap, undefined);
    const text = await mapCard(base, { prefix: "src/auth", repo: "web" });
    assert.equal(text.includes("sha"), false);

    const withGit = graphFromMaps(
      base.fileMap,
      base.factsMap,
      base.meta,
      {
        repo: "web",
        gitMap: {
          commits: {},
          blame: {
            "src/auth/verify.ts": [
              { start: 1, end: 10, sha: "aaa" },
              { start: 11, end: 20, sha: "bbb" },
              { start: 21, end: 22, sha: "aaa" },
            ],
          },
          decl_lines: {},
          sha_points: {},
        },
      },
    );

    const hot = await mapCard(withGit, { prefix: "src/auth", repo: "web" });
    assert.ok(hot.includes("hotspot 1 of 1"), hot);
    assert.ok(hot.includes(" src/auth/verify.ts 2 sha"), hot);
  });

  function doorArea(count: number) {
    const fileMap: FileMap = {
      "src/b/use.ts": file("src/b/use.ts"),
    };

    const calls = [];

    for (let i = 0; i < count; i++) {
      const id = `src/a/n${i}.ts`;
      const symbol = `${id}///foo/function`;

      fileMap[id] = file(id, { exports: { foo: { file: id, line: 1 } } });

      calls.push({
        role: "call" as const,
        name: "foo",
        symbol: `src/b/use.ts///foo/call${i}`,
        line: i + 1,
        origin: { file: id, symbol },
      });
    }

    const factsMap: FactsMap = {
      "src/b/use.ts": { facts: calls },
    };

    for (let i = 0; i < count; i++) {
      const id = `src/a/n${i}.ts`;

      factsMap[id] = {
        facts: [
          {
            role: "decl",
            name: "foo",
            symbol: `${id}///foo/function`,
            line: 1,
            declKind: "function",
          },
        ],
      };
    }

    return graphFromMaps(
      fileMap,
      factsMap,
      { root: "/proj" },
    );
  }

  it("doors below the limit have no more", async () => {
    const src = doorArea(1);

    setCardLimits(src, { MAP_DOORS: 2 });

    const text = await mapCard(src, { prefix: "src/a" });

    assert.ok(text.includes("doors 1 of 1"), text);
    assert.equal(text.includes("more doors"), false);

    assert.ok(
      text.includes(
        'open context({ queries: [{ file: "src/a/n0.ts", symbol: "foo", direction: "incoming" }] })',
      ),
      text,
    );
  });

  it("doors at the limit have no more", async () => {
    const src = doorArea(2);

    setCardLimits(src, { MAP_DOORS: 2 });

    const text = await mapCard(src, { prefix: "src/a" });

    assert.ok(text.includes("doors 2 of 2"), text);
    assert.equal(text.includes("more doors"), false);
  });

  it("more doors continues only the section without repeating the entry transition", async () => {
    const src = doorArea(3);

    setCardLimits(src, { MAP_DOORS: 2 });

    const first = await mapCard(src, { prefix: "src/a" });

    assert.ok(first.includes("doors 2 of 3"), first);

    assert.ok(
      first.includes('next map({ prefix: "src/a", more: "page:'),
      first,
    );

    assert.ok(first.includes("src/a/n0.ts:1"), first);
    assert.equal(first.includes("src/a/n2.ts"), false);

    assert.ok(
      first.includes(
        'open context({ queries: [{ file: "src/a/n0.ts", symbol: "foo", direction: "incoming" }] })',
      ),
      first,
    );

    const second = await mapCard(src, { prefix: "src/a", more: "doors 2" });

    assert.ok(second.includes("doors 1 of 3"), second);
    assert.ok(second.includes("src/a/n2.ts:1"), second);
    assert.equal(second.includes("more doors"), false);

    assert.ok(!second.includes("open context("), second);
  });

  it("q picks the frequent parent, also, and narrows src to a file", async () => {
    const phrase = "alpha module";

    const fileMap: FileMap = {
      "src/a/verify.ts": file("src/a/verify.ts", {
        exports: { foo: { file: "src/a/verify.ts", line: 1 } },
      }),
      "src/a/hash.ts": file("src/a/hash.ts"),
      "src/b/pay.ts": file("src/b/pay.ts"),
      "src/out.ts": file("src/out.ts"),
    };

    const factsMap: FactsMap = {
      "src/a/verify.ts": {
        facts: [
          {
            role: "decl",
            name: "foo",
            symbol: "src/a/verify.ts///foo/function",
            line: 1,
            declKind: "function",
          },
        ],
      },
      "src/a/hash.ts": {
        facts: [
          {
            role: "decl",
            name: "baz",
            symbol: "src/a/hash.ts///baz/function",
            line: 1,
            declKind: "function",
          },
        ],
      },
      "src/b/pay.ts": {
        facts: [
          {
            role: "decl",
            name: "bar",
            symbol: "src/b/pay.ts///bar/function",
            line: 1,
            declKind: "function",
          },
        ],
      },
      "src/out.ts": {
        facts: [
          {
            role: "call",
            name: "foo",
            symbol: "src/out.ts///foo/call",
            line: 2,
            origin: {
              file: "src/a/verify.ts",
              symbol: "src/a/verify.ts///foo/function",
            },
          },
        ],
      },
    };

    const src = graphFromMaps(
      fileMap,
      factsMap,
      { root: "/proj" },
      {
        chunkMap: {
          chunks: [
            await chunk(
              "src/a/verify.ts",
              phrase,
              {
                symbol: "src/a/verify.ts///foo/function",
              },
            ),
            await chunk(
              "src/a/hash.ts",
              phrase,
              {
                symbol: "src/a/hash.ts///baz/function",
              },
            ),
            await chunk(
              "src/b/pay.ts",
              phrase,
              {
                symbol: "src/b/pay.ts///bar/function",
              },
            ),
          ],
        },
      },
    );

    const text = await mapCard(src, { q: phrase });

    assert.ok(
      text.startsWith(`map src/a  from ${JSON.stringify(phrase)}`),
      text,
    );

    assert.ok(text.includes("also src/b  1"), text);

    assert.ok(
      text.includes(
        'open context({ queries: [{ file: "src/a/verify.ts", symbol: "foo", direction: "incoming" }] })',
      ),
      text,
    );

    const wideMap: FileMap = {
      "src/a.ts": file("src/a.ts", {
        exports: { foo: { file: "src/a.ts", line: 1 } },
      }),
      "src/b.ts": file("src/b.ts"),
      "lib/c.ts": file("lib/c.ts"),
      "src/out.ts": file("src/out.ts"),
    };

    const wideFacts: FactsMap = {
      "src/a.ts": {
        facts: [
          {
            role: "decl",
            name: "foo",
            symbol: "src/a.ts///foo/function",
            line: 1,
            declKind: "function",
          },
          {
            role: "decl",
            name: "baz",
            symbol: "src/a.ts///baz/function",
            line: 2,
            declKind: "function",
          },
        ],
      },
      "src/b.ts": {
        facts: [
          {
            role: "decl",
            name: "qux",
            symbol: "src/b.ts///qux/function",
            line: 1,
            declKind: "function",
          },
        ],
      },
      "lib/c.ts": {
        facts: [
          {
            role: "decl",
            name: "bar",
            symbol: "lib/c.ts///bar/function",
            line: 1,
            declKind: "function",
          },
        ],
      },
      "src/out.ts": {
        facts: [
          {
            role: "call",
            name: "foo",
            symbol: "src/out.ts///foo/call",
            line: 1,
            origin: { file: "src/a.ts", symbol: "src/a.ts///foo/function" },
          },
        ],
      },
    };

    const wide = graphFromMaps(
      wideMap,
      wideFacts,
      { root: "/proj" },
      {
        chunkMap: {
          chunks: [
            await chunk(
              "src/a.ts",
              `${phrase} foo`,
              {
                symbol: "src/a.ts///foo/function",
              },
            ),
            await chunk(
              "src/a.ts",
              `${phrase} baz`,
              {
                symbol: "src/a.ts///baz/function",
                line: 2,
              },
            ),
            await chunk(
              "src/b.ts",
              phrase,
              {
                symbol: "src/b.ts///qux/function",
              },
            ),
            await chunk(
              "lib/c.ts",
              phrase,
              {
                symbol: "lib/c.ts///bar/function",
              },
            ),
          ],
        },
      },
    );

    const narrowed = await mapCard(wide, { q: phrase });

    assert.ok(
      narrowed.startsWith(`map src/a.ts  from ${JSON.stringify(phrase)}`),
      narrowed,
    );

    assert.ok(narrowed.includes("also lib  1"), narrowed);

    assert.ok(
      narrowed.includes(
        'open context({ queries: [{ file: "src/a.ts", symbol: "foo", direction: "incoming" }] })',
      ),
      narrowed,
    );

    const tight = graphFromMaps(
      {
        "src/a/one/x.ts": file("src/a/one/x.ts", {
          exports: { foo: { file: "src/a/one/x.ts", line: 1 } },
        }),
        "src/a/two/y.ts": file("src/a/two/y.ts"),
        "src/out.ts": file("src/out.ts"),
      },
      {
        "src/a/one/x.ts": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "src/a/one/x.ts///foo/function",
              line: 1,
              declKind: "function",
            },
            {
              role: "decl",
              name: "baz",
              symbol: "src/a/one/x.ts///baz/function",
              line: 2,
              declKind: "function",
            },
          ],
        },
        "src/a/two/y.ts": {
          facts: [
            {
              role: "decl",
              name: "bar",
              symbol: "src/a/two/y.ts///bar/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
        "src/out.ts": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "src/out.ts///foo/call",
              line: 1,
              origin: {
                file: "src/a/one/x.ts",
                symbol: "src/a/one/x.ts///foo/function",
              },
            },
          ],
        },
      },
      { root: "/proj" },
      {
        chunkMap: {
          chunks: [
            await chunk(
              "src/a/one/x.ts",
              `${phrase} foo`,
              {
                symbol: "src/a/one/x.ts///foo/function",
              },
            ),
            await chunk(
              "src/a/one/x.ts",
              `${phrase} baz`,
              {
                symbol: "src/a/one/x.ts///baz/function",
                line: 2,
              },
            ),
            await chunk(
              "src/a/two/y.ts",
              phrase,
              {
                symbol: "src/a/two/y.ts///bar/function",
              },
            ),
          ],
        },
      },
    );

    const tightText = await mapCard(tight, { q: phrase });
    assert.ok(tightText.startsWith("map src/a/one"), tightText);
    assert.equal(tightText.includes("also"), false);
  });

  it("empty phrase and a phrase with no decl are no-semantic", async () => {
    assert.equal(await mapCard(sample(), { q: "   " }), "no-semantic");

    assert.equal(
      await mapCard(sample(), { q: "zzzznotatoken" }),
      "no-semantic",
    );

    const missing = await runCardTool(
      sample(),
      "map",
      { queries: [{}] },
    );

    assert.match(missing, /^invalid-input: queries\[0\]: Укажи prefix или q$/);
  });
});
