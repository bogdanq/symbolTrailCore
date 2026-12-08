/** Контракт полного списка входящих связей context и отдельного списка объявлений. */
import assert from "node:assert/strict";
import { it } from "node:test";
import path from "node:path";
import { buildFileGraph } from "../../../../code-index/file-graph";
import { buildFactsMap } from "../../../../code-index/fact-graph";
import { createJavascriptPack } from "../../../../code-index/lang";
import { openIndex, writeRepo } from "../../../../sqlite/store";
import { collectDelivery as runCardTool } from "../../../context-delivery-fixture.ts";
import { graphFromMaps, indexFromMaps } from "../../../load";
import { parseMcpCall } from "../../../cli/parse-call";
import { decl, fact, project, withFiles } from "../fixture";
import { mapsOf, sqlIndex } from "./sql-fixture";
import { setCardLimits } from "../shared/limits";

it("distinguishes a missing context target from a declaration without relationships", async () => {
  const graph = project({
    "a.js": [
      decl(
        "a.js",
        "foo",
        1,
      ),
    ],
  });

  for (const direction of ["incoming", "outgoing", "both"] as const) {
    const missing = await runCardTool(
      graph,
      "context",
      { queries: [{ file: "a.js", symbol: "missing", direction }] },
    );

    assert.match(missing, /^no-symbol: "missing" · "a\.js"$/m);

    const found = await runCardTool(
      graph,
      "context",
      { queries: [{ file: "a.js", symbol: "foo", direction }] },
    );

    assert.match(found, /a\.js:1/);
    assert.match(found, /^(?:incoming 0 files=0|outgoing 0)$/m);
  }
});

it("counts a call at the same path in another repository as external", async () => {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const library = {
    ...project({
      "a.js": [
        target,
        fact(
          "a.js",
          "call",
          "foo",
          2,
          {
            origin: { file: "a.js", symbol: target.symbol },
          },
        ),
      ],
    }),
    repo: "lib",
  };

  const app = {
    ...project({
      "a.js": {
        tag: "test",
        facts: [
          fact(
            "a.js",
            "call",
            "foo",
            3,
            {
              origin: { repo: "lib", file: "a.js", symbol: target.symbol },
            },
          ),
        ],
      },
    }),
    repo: "app",
  };

  const graph = indexFromMaps([library, app], { root: "/fixture" });

  const text = await runCardTool(
    graph,
    "context",
    { queries: [{ repo: "lib", file: "a.js", symbol: "foo" }] },
  );

  assert.match(text, /^ repo lib\n  a\.js:2 call foo$/m);
  assert.match(text, /^ repo app\n  test 1 call\n   a\.js:3 call foo$/m);
});

it("keeps a read passed as an argument beside a call on the same line", async () => {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const origin = { file: "a.js", symbol: target.symbol };

  const graph = project({
    "a.js": [target],
    "b.js": [
      fact(
        "b.js",
        "call",
        "foo",
        2,
        { origin, args: ["foo"] },
      ),
      fact(
        "b.js",
        "ref",
        "foo",
        2,
        { origin },
      ),
    ],
  });

  const text = await runCardTool(
    graph,
    "context",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  assert.match(text, /^incoming 2 files=\d+$/m);
  assert.match(text, /^ b\.js\n  2 call foo · args foo$/m);
  assert.match(text, /^  2 read foo$/m);
});

it("marks only the identical fact as shared between both directions", async () => {
  const file = "a.js";

  const target = decl(
    file,
    "foo",
    1,
  );

  const origin = { file, symbol: target.symbol };

  const graph = project({
    [file]: [
      target,
      fact(
        file,
        "call",
        "foo",
        2,
        {
          origin,
          parent: target.symbol,
          call_start: 10,
        },
      ),
      fact(
        file,
        "ref",
        "foo",
        2,
        { origin, name_start: 10 },
      ),
      fact(
        file,
        "call",
        "foo",
        2,
        {
          parent: target.symbol,
          call_start: 20,
        },
      ),
    ],
  });

  const text = await runCardTool(
    graph,
    "context",
    {
      queries: [{ file, symbol: "foo" }],
    },
  );

  assert.match(text, /^incoming 2 files=\d+$/m);
  assert.match(text, /^outgoing 2$/m);
  assert.match(text, /^  2@10 call foo · .*also outgoing · foo:1$/m);
  assert.match(text, /^  2@10 read foo$/m);
  assert.match(text, /^ a\.js:2@20 call foo · unresolved · foo:1$/m);
  assert.equal((text.match(/also outgoing/g) ?? []).length, 1);
});

it("reports missing legacy positions instead of guessing a same-line reexport", () =>
  withFiles(
    {
      "a.js": "export function foo() {} export function bar() {}\n",
      "barrel.js": 'export { bar as renamed } from "./a.js";\n',
    },
    async (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      for (const node of Object.values(fileMap)) {
        for (const target of Object.values(node.exports)) delete target.offset;
      }

      const graph = graphFromMaps(
        fileMap,
        buildFactsMap(fileMap),
        { root },
      );

      const text = await runCardTool(
        graph,
        "context",
        { queries: [{ file: "a.js", symbol: "foo" }] },
      );

      assert.match(text, /^incoming 0 files=\d+$/m);

      assert.match(
        text,
        /reexports unresolved:.*complete covers resolved places only/,
      );

      assert.doesNotMatch(text, /reexport .*barrel\.js · \d/);
    },
  ));

it("opens an export with only an indexed import and keeps the transition in its repository", async () => {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const graph = project({
    "a.js": {
      facts: [target],
      exports: ["foo"],
      in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 1 }],
    },
    "b.js": [],
  });

  graph.repo = "app";

  const text = await runCardTool(
    graph,
    "context",
    { queries: [{ file: "a.js", repo: "app" }] },
  );

  assert.match(text, /fanIn=0 testCall=0/);

  assert.match(
    text,
    /open context.*symbol: "foo".*repo: "app".*direction: "incoming"/,
  );
});

it("prioritizes production usages and includes later type and test evidence by continuation", async () => {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const origin = { file: "a.js", symbol: target.symbol };

  const graph = project({
    "a.js": [target],
    "b.js": Array.from({ length: 4 }, (_, index) =>
      fact(
        "b.js",
        "call",
        "foo",
        index + 1,
        { origin },
      ),
    ),
    "c.ts": [
      fact(
        "c.ts",
        "type",
        "foo",
        1,
        { origin },
      ),
    ],
    "z.test.js": {
      tag: "test",
      facts: [
        fact(
          "z.test.js",
          "call",
          "foo",
          1,
          { origin },
        ),
      ],
    },
  });

  setCardLimits(graph, { CONTEXT_LIST: 2 });

  const text = await runCardTool(
    graph,
    "context",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  assert.match(text, /^incoming 6 files=\d+$/m);
  assert.match(text, /^selection 0\+2\/6 partial/m);
  assert.match(text, /^ b\.js\n  1 2 call foo$/m);
  assert.doesNotMatch(text, /c\.ts|z\.test\.js/);

  const all = await runCardTool(
    graph,
    "context",
    {
      queries: [{ file: "a.js", symbol: "foo", more: "all" }],
    },
  );

  assert.match(all, /^ c\.ts:1 type foo$/m);
  assert.match(all, /^  z\.test\.js:1 call foo$/m);
});

it("returns more than 80 compact sites, including non-call and test roles", async () => {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const origin = { file: "a.js", symbol: target.symbol };

  const graph = project({
    "a.js": [
      target,
      fact(
        "a.js",
        "ref",
        "foo",
        2,
        { origin },
      ),
    ],
    "b.js": Array.from({ length: 120 }, (_, index) =>
      fact(
        "b.js",
        "call",
        "foo",
        index + 1,
        { origin },
      ),
    ),
    "c.ts": [
      fact(
        "c.ts",
        "type",
        "foo",
        1,
        { origin },
      ),
    ],
    "b.test.js": {
      tag: "test",
      facts: [
        fact(
          "b.test.js",
          "call",
          "foo",
          1,
          { origin },
        ),
        fact(
          "b.test.js",
          "ref",
          "foo",
          2,
          { origin },
        ),
      ],
    },
  });

  const text = await runCardTool(
    graph,
    "context",
    {
      queries: [{ file: "a.js", symbol: "foo", more: "all" }],
    },
  );

  assert.match(text, /^incoming 124 files=\d+$/m);
  assert.doesNotMatch(text, /^selection\b/m);
  assert.match(text, /^ c\.ts:1 type foo$/m);
  assert.match(text, /b\.test\.js/);
  assert.doesNotMatch(text, /^page /m);
});

for (const role of ["ref", "type"] as const) {
  it(`opens an export whose only consumer is ${role}`, async () => {
    const target = decl(
      "a.js",
      "foo",
      1,
    );

    const graph = project({
      "a.js": { facts: [target], exports: ["foo"] },
      "b.js": [
        fact(
          "b.js",
          role,
          "foo",
          2,
          {
            origin: { file: "a.js", symbol: target.symbol },
          },
        ),
      ],
    });

    const text = await runCardTool(
      graph,
      "context",
      {
        queries: [{ file: "a.js" }],
      },
    );

    assert.match(text, /decls=1/);
    assert.match(text, /fanIn=0 testCall=0/);

    const open = text
      .split("\n")
      .find((line) => line.trimStart().startsWith("open "));

    assert.ok(open, text);
    const parsed = parseMcpCall(open.trim().slice(5));
    assert.ok(!("error" in parsed));

    assert.deepEqual(parsed.args.queries, [
      { file: "a.js", symbol: "foo", direction: "incoming" },
    ]);

    const consumers = await runCardTool(
      graph,
      parsed.tool,
      parsed.args,
    );

    assert.match(consumers, /^incoming 1 files=1$/m);
    assert.match(consumers, /b\.js:2/);
  });
}

it("preserves constructor type arguments and exact reexport addresses in maps and SQLite", () =>
  withFiles(
    {
      "a.ts": "export type T = { value: number };\nexport function foo() {}\n",
      "barrel.ts":
        'export {\n  foo as renamed,\n} from "./a.ts";\nexport type {\n  T,\n} from "./a.ts";\n',
      "use.ts":
        'import type { T } from "./a.ts";\nexport function make(): Map<string, T> {\n  return new Map<string, T>();\n}\n',
    },
    async (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const graph = graphFromMaps(
        fileMap,
        factsMap,
        { root },
      );

      const db = openIndex(path.join(root, "index.sqlite"));

      try {
        writeRepo(
          db,
          "app",
          mapsOf(graph),
          { root, at: "one" },
        );

        const index = sqlIndex(db, root);
        graph.meta.version = index.meta.version;

        assert.ok(
          factsMap["use.ts"]!.facts.some(
            (site) =>
              site.role === "type" &&
              site.name === "T" &&
              site.line === 3 &&
              site.origin?.file === "a.ts",
          ),
        );

        for (const symbol of ["T", "foo"]) {
          const args = { queries: [{ file: "a.ts", symbol }] };

          const text = await runCardTool(
            graph,
            "context",
            args,
          );

          assert.equal(
            text,
            await runCardTool(
              index,
              "context",
              args,
            ),
          );

          assert.match(
            text,
            symbol === "T"
              ? /barrel\.ts:5(?::\d+)? reexport T/
              : /barrel\.ts:2:\d+ reexport renamed/,
          );

          if (symbol === "T") assert.match(text, /^ +2:\d+ 3:\d+ type T\b/m);
        }
      }

      finally {
        db.close();
      }
    },
  ));
