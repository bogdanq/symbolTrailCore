import assert from "node:assert/strict";
import { it } from "node:test";
import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import { cycleView, heatPoints, mapView } from "./graph";

function file(id: string, overrides: Partial<FileSlice> = {}): FileSlice {
  return {
    repo: "app",
    id,
    absPath: `/app/${id}`,
    size: 10,
    in: [],
    out: [],
    exports: {},
    ...overrides,
  };
}

function call(overrides: Partial<ChainRow> = {}): ChainRow {
  return {
    repo: "app",
    file: "outside.ts",
    line: 2,
    role: "call",
    name: "main",
    symbol: "call",
    lineStart: null,
    lineEnd: null,
    originRepo: null,
    originFile: "src/main.ts",
    originSymbol: "main",
    ...overrides,
  };
}

it("connects exported entry points to neighbor folders, deduplicating repeated imports", () => {
  const files = [
    file("src/main.ts", {
      exports: { main: { file: "src/main.ts", line: 1 } },
      out: [
        { to: "lib/target.ts", kind: "import", specifiers: [], repo: "remote" },
        { to: "lib/target.ts", kind: "import", specifiers: [], repo: "remote" },
        { to: "src/local.ts", kind: "import", specifiers: [] },
      ],
    }),
  ];

  const graph = mapView(
    "app",
    "src",
    files,
    [call()],
    false,
  );

  assert.deepEqual(graph.edges, [
    {
      from: "app:door/src/main.ts/main",
      to: "app:dir/remote/lib",
      kind: "import",
    },
  ]);

  assert.equal(graph.nodes.length, 2);
  assert.equal(graph.nodes[0].file, "src/main.ts");

  assert.deepEqual(graph.directories?.get("app:dir/remote/lib"), {
    repo: "remote",
    path: "lib",
  });
});

it("hides entry points reached only by test calls and excludes test source files", () => {
  const files = [
    file("src/main.ts", {
      exports: { main: { file: "src/main.ts", line: 1 } },
    }),
    file("test/main.test.ts", { tag: "test" }),
  ];

  const rows = [call({ file: "test/main.test.ts" })];

  assert.equal(
    mapView(
      "app",
      "src",
      files,
      rows,
      false,
    ).nodes.length,
    1,
  );

  assert.deepEqual(
    mapView(
      "app",
      "src",
      files,
      rows,
      true,
    ).nodes,
    [],
  );
});

it("keeps import and reexport cycles and excludes tests without dropping unrelated nodes", () => {
  const files = [
    file("src/a.ts", {
      out: [{ to: "src/b.ts", kind: "import", specifiers: [] }],
    }),
    file("src/b.ts", {
      tag: "test",
      out: [{ to: "src/a.ts", kind: "reexport", specifiers: [] }],
    }),
    file("src/alone.ts"),
  ];

  const graph = cycleView(
    "app",
    "src",
    files,
    false,
  );

  assert.deepEqual(
    graph.nodes.map((node) => node.id),
    ["app:src/a.ts", "app:src/b.ts"],
  );

  assert.deepEqual(graph.edges, [
    { from: "app:src/a.ts", to: "app:src/b.ts", cycle: true, kind: "import" },
    { from: "app:src/b.ts", to: "app:src/a.ts", cycle: true, kind: "reexport" },
  ]);

  assert.deepEqual(
    cycleView(
      "app",
      "src",
      files,
      true,
    ),
    { nodes: [], edges: [] },
  );
});

it("uses the first heat row and falls back to file size while applying repo, prefix and test filters", () => {
  const files = [
    file("src/a.ts"),
    file("src/b.ts"),
    file("src/test.ts", { tag: "test" }),
    file("other.ts"),
    file("src/remote.ts", { repo: "remote" }),
  ];

  const heat = [
    { id: "src/a.ts", lines: 20, shas: 3, size: null },
    { id: "src/a.ts", lines: 99, shas: 8, size: 100 },
  ];

  assert.deepEqual(
    heatPoints(
      "app",
      "src",
      files,
      heat,
      true,
    ),
    [
      { id: "app:src/a.ts", label: "src/a.ts", lines: 20, shas: 3, size: 10 },
      { id: "app:src/b.ts", label: "src/b.ts", lines: null, shas: 0, size: 10 },
    ],
  );
});
