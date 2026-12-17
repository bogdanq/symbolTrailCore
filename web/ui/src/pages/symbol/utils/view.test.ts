import assert from "node:assert/strict";
import { it } from "node:test";
import type { ChainRow } from "@/api/chain/types";
import { layoutGraph } from "@/shared/components/graph/layout/graph";
import { symbolGraph } from "./view.ts";

const DECLARATION: ChainRow = {
  repo: "app",
  file: "src/main.ts",
  line: 1,
  role: "decl",
  name: "main",
  symbol: "main",
  lineStart: 1,
  lineEnd: 5,
  originRepo: null,
  originFile: null,
  originSymbol: null,
};

function target(overrides: Partial<ChainRow> = {}): ChainRow {
  return {
    ...DECLARATION,
    line: 2,
    role: "call",
    symbol: "call",
    originRepo: "remote",
    originFile: "lib/target.ts",
    originSymbol: "target",
    ...overrides,
  };
}

function targetNode(rows: ChainRow[]) {
  const graph = symbolGraph(
    "app",
    rows,
    "target",
  );

  const node = graph.nodes.find((item) => item.id === "app:target");

  assert.ok(node);

  return node;
}

it("places external targets in the owning repo and target file", () => {
  const graph = symbolGraph(
    "app",
    [DECLARATION, target()],
    "main",
  );

  const node = graph.nodes.find((item) => item.id === "app:target");

  assert.ok(node);
  assert.equal(node.repo, "remote");
  assert.equal(node.file, "lib/target.ts");

  assert.deepEqual(graph.edges, [
    {
      from: "app:main",
      to: "app:target",
      kind: "call",
      site: { name: "main", line: 2 },
    },
  ]);

  const laid = layoutGraph(graph.nodes);

  const frame = laid.frames.find((item) => item.label === "remote");

  const point = laid.points.find((item) => item.id === node.id);

  assert.ok(frame);
  assert.ok(point);
  assert.ok(Math.abs(point.x - frame.x) + point.span / 2 <= frame.w / 2);
  assert.ok(Math.abs(point.y - frame.y) + point.span / 2 <= frame.h / 2);

  assert.ok(
    laid.frames.some(
      (item) => item.kind === "file" && item.label === "target.ts",
    ),
  );
});

it("resolves a root from one origin but leaves ambiguous repository ownership unknown", () => {
  const root = targetNode([DECLARATION, target()]);
  assert.equal(root.repo, "remote");
  assert.equal(root.file, "lib/target.ts");

  const unknown = targetNode([
    DECLARATION,
    target(),
    target({ originRepo: "another", originFile: "different/target.ts" }),
  ]);

  assert.equal(unknown.repo, undefined);
  assert.equal(unknown.file, undefined);
});

it("retains repository ownership without guessing between two files in that repository", () => {
  const root = targetNode([
    DECLARATION,
    target(),
    target({ originFile: "lib/other.ts" }),
  ]);

  assert.equal(root.repo, "remote");
  assert.equal(root.file, undefined);
});

it("uses read references as origins and ignores writes and missing target files", () => {
  const root = targetNode([
    DECLARATION,
    target({ role: "ref", access: "read" }),
    target({ role: "ref", access: "write", originRepo: "wrong" }),
    target({ originFile: null, originRepo: "unknown" }),
  ]);

  assert.equal(root.repo, "remote");
  assert.equal(root.file, "lib/target.ts");
});

it("falls back to the row repository for an origin without originRepo", () => {
  const root = targetNode([DECLARATION, target({ originRepo: null })]);
  assert.equal(root.repo, "app");
  assert.equal(root.file, "lib/target.ts");
});

it("keeps a local declaration's file and leaves an empty origin path unset", () => {
  const graph = symbolGraph(
    "app",
    [DECLARATION],
    "main",
  );

  assert.equal(graph.nodes[0]?.file, "src/main.ts");
  const root = targetNode([DECLARATION, target({ originFile: "" })]);
  assert.equal(root.repo, "remote");
  assert.equal(root.file, undefined);
});

it("retains the local binding and final origin without a second edge for a direct initializer", () => {
  const res: ChainRow = {
    ...DECLARATION,
    name: "res",
    symbol: "res",
    initializedBy: "foo",
    line: 7,
    lineStart: 7,
    lineEnd: 7,
  };

  const foo: ChainRow = {
    ...DECLARATION,
    name: "foo",
    symbol: "foo",
    line: 8,
    lineStart: 8,
    lineEnd: 9,
  };

  const use = target({ name: "res", resultBinding: "res" });

  const direct = target({
    name: "foo",
    line: 7,
    originFile: foo.file,
    originRepo: null,
    originSymbol: foo.symbol,
  });

  const graph = symbolGraph(
    "app",
    [DECLARATION, res, foo, use, { ...use, line: 3 }, direct],
    "foo",
  );

  assert.deepEqual(
    graph.edges.map(({ from, to, kind }) => [from, to, kind]),
    [
      ["app:main", "app:target", "call"],
      ["app:main", "app:res", "call"],
      ["app:res", "app:foo", "call"],
    ],
  );
});
