/** Контракт полного адресного списка callers и отдельного списка объявлений. */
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
    "callers",
    { queries: [{ repo: "lib", file: "a.js", symbol: "foo" }] },
  );

  assert.match(text, /fanIn 1 · fanOut 0 · testCall 1 · fragilityCallers 1/);
  assert.match(text, /callers 2 · 2 files/);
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
    "callers",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  assert.match(text, /callers 2 · 1 files/);
  assert.match(text, /b.js:2 call/);
  assert.match(text, /b.js:2 read/);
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
        "callers",
        { queries: [{ file: "a.js", symbol: "foo" }] },
      );

      assert.match(text, /callers 0/);

      assert.match(
        text,
        /reexports unresolved:.*complete covers resolved places only/,
      );

      assert.doesNotMatch(text, /barrel.js:\d.*reexport/);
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
    "callers",
    { queries: [{ file: "a.js", repo: "app" }] },
  );

  assert.match(text, /fanIn 0 testCall 0/);
  assert.match(text, /open callers.*symbol: "foo".*repo: "app"/);
});

it("reports unseen test and role categories when an explicit page limit applies", async () => {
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

  setCardLimits(graph, { CALLERS_LIST: 2 });

  const text = await runCardTool(
    graph,
    "callers",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  assert.match(
    text,
    /categories covered · prod call 2\/4 · prod type 0\/1 · test call 0\/1/,
  );

  assert.match(text, /remaining 4.*partial/);
  assert.doesNotMatch(text, /^test /m);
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
    "callers",
    {
      queries: [{ file: "a.js", symbol: "foo" }],
    },
  );

  assert.match(text, /callers 124 · 4 files/);
  assert.match(text, /total 124.*shown 124.*remaining 0.*complete/);
  assert.match(text, /c\.ts:1 type/);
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
      "callers",
      {
        queries: [{ file: "a.js" }],
      },
    );

    assert.match(text, /1 decls/);
    assert.match(text, /fanIn 0 testCall 0/);

    const open = text
      .split("\n")
      .find((line) => line.trimStart().startsWith("open "));

    assert.ok(open, text);
    const parsed = parseMcpCall(open.trim().slice(5));
    assert.ok(!("error" in parsed));

    const consumers = await runCardTool(
      graph,
      parsed.tool,
      parsed.args,
    );

    assert.match(consumers, /callers 1 · 1 files/);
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
            "callers",
            args,
          );

          assert.equal(
            text,
            await runCardTool(
              index,
              "callers",
              args,
            ),
          );

          assert.match(
            text,
            symbol === "T"
              ? /barrel\.ts:5.*reexport/
              : /barrel\.ts:2.*reexport/,
          );

          if (symbol === "T") assert.match(text, /3:.*type|type.*3:/);
        }
      }

      finally {
        db.close();
      }
    },
  ));
