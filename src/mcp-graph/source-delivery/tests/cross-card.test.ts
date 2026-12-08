import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { it } from "node:test";
import { parseMcpCall } from "../../cli/parse-call.ts";
import { commit } from "../../facts-query/card/review/tests/fixture.ts";
import { withFiles } from "../../facts-query/card/fixture.ts";
import { setCardLimits } from "../../facts-query/card/shared/limits.ts";
import { graphFromSources } from "../../prepared-delivery/fixture.ts";
import type { GraphData } from "../../types.ts";
import { PARENT, sourceClient, withSourceSession } from "./fixture.ts";

function annotateGraph(graph: GraphData): void {
  const declaration = graph.factsMap?.["a.js"].facts.find(
    (fact) => fact.name === "a" && fact.role === "decl",
  );

  assert.ok(declaration?.symbol);
  const sha = "a".repeat(40);

  graph.gitMap = {
    commits: {},
    blame: {},
    decl_lines: {},
    sha_points: { [sha]: [{ file: "a.js", symbol: declaration.symbol }] },
  };

  graph.issueMap = {
    issues: {
      "GRAPH-12": { id: "GRAPH-12", title: "task", status: "", url: "" },
    },
    commit_issue: { [sha]: ["GRAPH-12"] },
  };
}

it("shares source coverage across context directions and subtracts a previously delivered body", () => {
  return withSourceSession({ "a.js": PARENT }, async ({ request }) => {
    const query = { file: "a.js", symbol: "parent" };
    const first = await request("context", query);

    const incoming = await request("context", {
      file: "a.js",
      symbol: "a",
      direction: "incoming",
    });

    const repeated = await request("context", query);

    assert.match(first, /return 'PARENT_BODY'/);
    assert.doesNotMatch(incoming, /PARENT_BODY/);
    assert.doesNotMatch(incoming, /^\s*4\s+a\(\);/m);
    assert.match(incoming, /context already delivered 3-7/);
    assert.doesNotMatch(repeated, /a\(\);/);
    assert.match(repeated, /context already delivered/);
  });
});

for (const extension of ["js", "ts"]) {
  it(`keeps paginated dead catalogs outside source coverage (${extension})`, () => {
    const file = `a.${extension}`;
    const type = extension === "ts" ? ": string" : "";
    const source = `function orphan()${type} {\n\n  return 'ORPHAN_BODY';\n}`;

    return withSourceSession(
      { [file]: source },
      async ({ graph, request, replay }) => {
        setCardLimits(graph, { DEAD_LIST: 1 });

        const first = await request("dead", { src: file });

        const page = first.match(/^page (dead\(.+\))$/m);

        assert.ok(page, first);

        const next = parseMcpCall(page[1]!);

        assert.ok(!("error" in next), page[1]);

        const catalog = await replay(next);
        const all = await request("dead", { src: file, more: "all" });

        for (const text of [catalog, all]) {
          assert.match(text, /1:10-4 decl orphan no-usages/);

          assert.doesNotMatch(
            text,
            /function orphan|ORPHAN_BODY|context already delivered/,
          );
        }

        const body = await request("context", { file, symbol: "orphan" });

        assert.match(body, /ORPHAN_BODY/);
        assert.doesNotMatch(body, /context already delivered/);
        assert.match(body, /^2 $/m);
      },
    );
  });
}

it("accounts for annotated find snippets and leaves declarations to context", () => {
  const source = PARENT.replace("  a();", "  a(); // TODO inspect");

  return withSourceSession({ "a.js": source }, async ({ graph, request }) => {
    annotateGraph(graph);
    const query = { issue: "GRAPH-12" };

    assert.match(await request("find", query), /function a/);
    assert.doesNotMatch(await request("find", query), /function a/);

    const found = await request("find", { file: "a.js", line: 2 });

    assert.match(found, /^points=1 files=1$/m);
    assert.doesNotMatch(found, /PARENT_BODY/);

    assert.match(
      await request("context", { file: "a.js", symbol: "parent" }),
      /PARENT_BODY/,
    );
  });
});

it("leaves structural cards and declaration catalogs outside source coverage", () => {
  return withSourceSession({ "a.js": PARENT }, async ({ request }) => {
    const requests = [
      { name: "map", query: { prefix: "a.js" } },
      { name: "cycles", query: { file: "a.js" } },
      { name: "cycles", query: { scope: "repo" } },
      { name: "context", query: { file: "a.js" } },
      { name: "find", query: { name: "parent", raw: true } },
    ];

    for (const { name, query } of requests) {
      const first = await request(name, query);
      const second = await request(name, query);

      assert.equal(second, first);
      assert.doesNotMatch(second, /context already delivered/);
    }

    assert.match(
      await request("context", { file: "a.js", symbol: "parent" }),
      /PARENT_BODY/,
    );
  });
});

it("preserves raw review diffs while deduplicating external consumer source", () => {
  const target = "export function selected() {\n  return 'BEFORE';\n}";

  const consumer =
    "function parent() {\n  selected();\n  return 'EXTERNAL_BODY';\n}";

  return withFiles(
    { "a.js": target, "b.js": consumer },
    async (root, absolute) => {
      commit(root);
      const changed = target.replace("BEFORE", "AFTER!");
      writeFileSync(absolute["a.js"], changed);

      const graph = graphFromSources(root, {
        "a.js": changed,
        "b.js": consumer,
      });

      const { request } = sourceClient(graph);
      const first = await request("review", { files: ["a.js"] });
      const second = await request("review", { files: ["a.js"] });

      assert.match(first, /EXTERNAL_BODY/);
      assert.doesNotMatch(second, /EXTERNAL_BODY/);
      assert.match(second, /\[SOURCE\] b\.js\n context already delivered 1-4/);
      assert.match(second, /\+  return 'AFTER!'/);
      assert.match(second, /-  return 'BEFORE'/);
    },
  );
});
