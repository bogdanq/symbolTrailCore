import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { it } from "node:test";
import { commit } from "../../facts-query/card/review/tests/fixture.ts";
import { withFiles } from "../../facts-query/card/fixture.ts";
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

it("shares source coverage across cards and subtracts a previously delivered body", () => {
  return withSourceSession({ "a.js": PARENT }, async ({ request }) => {
    const query = { file: "a.js", symbol: "parent" };
    const first = await request("callees", query);
    const caller = await request("callers", { file: "a.js", symbol: "a" });
    const repeated = await request("callees", query);

    assert.match(first, /return 'PARENT_BODY'/);
    assert.doesNotMatch(caller, /PARENT_BODY/);
    assert.doesNotMatch(caller, /^\s*4\s+a\(\);/m);
    assert.match(caller, /context already delivered 3-7/);
    assert.doesNotMatch(repeated, /a\(\);/);
    assert.match(repeated, /context already delivered/);
  });
});

it("accounts for multiline dead snippets without claiming unprinted blank lines", () => {
  const source = "function orphan() {\n\n  return 'ORPHAN_BODY';\n}";

  return withSourceSession({ "a.js": source }, async ({ request }) => {
    assert.match(await request("dead", { src: "a.js" }), /ORPHAN_BODY/);

    const body = await request("callees", { file: "a.js", symbol: "orphan" });

    assert.doesNotMatch(body, /ORPHAN_BODY/);
    assert.match(body, /context already delivered 1,3-4/);
    assert.match(body, /^2 $/m);
  });
});

it("accounts for annotated find snippets and automatically opened callers", () => {
  const source = PARENT.replace("  a();", "  a(); // TODO inspect");

  return withSourceSession({ "a.js": source }, async ({ graph, request }) => {
    annotateGraph(graph);
    const query = { issue: "GRAPH-12" };

    assert.match(await request("find", query), /function a/);
    assert.doesNotMatch(await request("find", query), /function a/);

    assert.match(
      await request("find", { file: "a.js", line: 2 }),
      /PARENT_BODY/,
    );

    assert.doesNotMatch(
      await request("callers", { file: "a.js", symbol: "a" }),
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
      { name: "callers", query: { file: "a.js" } },
      { name: "find", query: { name: "parent", raw: true } },
    ];

    for (const { name, query } of requests) {
      const first = await request(name, query);
      const second = await request(name, query);

      assert.equal(second, first);
      assert.doesNotMatch(second, /context already delivered/);
    }

    assert.match(
      await request("callees", { file: "a.js", symbol: "parent" }),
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
