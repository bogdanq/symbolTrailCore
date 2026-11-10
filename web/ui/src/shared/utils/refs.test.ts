import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import { exportRefs } from "./refs.ts";

function row(
  patch: Pick<ChainRow, "role" | "symbol" | "file"> & Partial<ChainRow>,
): ChainRow {
  return {
    role: patch.role,
    name: patch.name ?? patch.symbol,
    symbol: patch.symbol,
    line: patch.line ?? 1,
    file: patch.file,
    repo: patch.repo ?? "web",
    originFile: patch.originFile ?? null,
    originSymbol: patch.originSymbol ?? null,
    originRepo: patch.originRepo ?? null,
    lineStart: patch.lineStart ?? null,
    lineEnd: patch.lineEnd ?? null,
    access: patch.access,
    parent: patch.parent,
    declKind: patch.declKind,
  };
}

function slice(id: string, patch: Partial<FileSlice> = {}): FileSlice {
  return {
    id,
    repo: "web",
    absPath: id,
    size: null,
    out: [],
    in: [],
    exports: {},
    ...patch,
  };
}

describe("exportRefs", () => {
  it("binds the function on the export line, not the parameter beside it", () => {
    const rows: ChainRow[] = [
      row({
        role: "decl",
        symbol: "foo",
        name: "foo",
        file: "a.js",
        line: 2,
        declKind: "function",
      }),
      row({
        role: "decl",
        symbol: "fooParam",
        name: "foo",
        file: "a.js",
        line: 2,
        declKind: "parameter",
      }),
      row({
        role: "call",
        symbol: "b.js//foo",
        file: "b.js",
        line: 4,
        originFile: "a.js",
        originSymbol: "foo",
      }),
      row({
        role: "call",
        symbol: "b.js//param",
        file: "b.js",
        line: 5,
        originFile: "a.js",
        originSymbol: "fooParam",
      }),
    ];

    assert.deepEqual(
      exportRefs(
        rows,
        "web",
        { file: "a.js", line: 2 },
        "foo",
      ),
      [{ repo: "web", file: "b.js", line: 4, role: "call" }],
    );
  });

  it("follows an alias to the decl on that line", () => {
    const rows: ChainRow[] = [
      row({
        role: "decl",
        symbol: "foo",
        name: "foo",
        file: "a.js",
        line: 4,
        declKind: "function",
      }),
      row({
        role: "decl",
        symbol: "a",
        name: "a",
        file: "a.js",
        line: 4,
        declKind: "parameter",
      }),
      row({
        role: "ref",
        symbol: "b.js//foo",
        file: "b.js",
        line: 3,
        access: "read",
        originFile: "a.js",
        originSymbol: "foo",
      }),
      row({
        role: "call",
        symbol: "b.js//a",
        file: "b.js",
        line: 8,
        originFile: "a.js",
        originSymbol: "a",
      }),
    ];

    assert.deepEqual(
      exportRefs(
        rows,
        "web",
        { file: "a.js", line: 4 },
        "bar",
      ),
      [{ repo: "web", file: "b.js", line: 3, role: "read" }],
    );
  });

  it("finds a barrel name when the showcase line is not the decl line", () => {
    const rows: ChainRow[] = [
      row({
        role: "decl",
        symbol: "openIndex",
        name: "openIndex",
        file: "open.ts",
        line: 17,
        declKind: "function",
      }),
      row({
        role: "call",
        symbol: "app.ts//open",
        file: "app.ts",
        line: 2,
        originFile: "open.ts",
        originSymbol: "openIndex",
      }),
    ];

    assert.deepEqual(
      exportRefs(
        rows,
        "web",
        { file: "open.ts", line: 2 },
        "openIndex",
      ),
      [{ repo: "web", file: "app.ts", line: 2, role: "call" }],
    );
  });

  it("keeps a call from another repo and drops a same symbol with another home", () => {
    const rows: ChainRow[] = [
      row({
        role: "decl",
        symbol: "foo",
        name: "foo",
        file: "index.ts",
        repo: "ui",
        line: 1,
        declKind: "function",
      }),
      row({
        role: "call",
        symbol: "b.ts//foo",
        file: "b.ts",
        repo: "web",
        line: 2,
        originFile: "index.ts",
        originSymbol: "foo",
        originRepo: "ui",
      }),
      row({
        role: "call",
        symbol: "c.ts//foo",
        file: "c.ts",
        repo: "web",
        line: 3,
        originFile: "index.ts",
        originSymbol: "foo",
      }),
      row({
        role: "ref",
        symbol: "index.ts//foo",
        file: "index.ts",
        repo: "ui",
        line: 4,
        access: "write",
        originFile: "index.ts",
        originSymbol: "foo",
      }),
    ];

    assert.deepEqual(
      exportRefs(
        rows,
        "ui",
        { file: "index.ts", line: 1 },
        "foo",
      ),
      [
        { repo: "ui", file: "index.ts", line: 4, role: "write" },
        { repo: "web", file: "b.ts", line: 2, role: "call" },
      ],
    );
  });

  it("keeps a type use that points at the decl", () => {
    const rows: ChainRow[] = [
      row({
        role: "decl",
        symbol: "FactRole",
        name: "FactRole",
        file: "types.ts",
        line: 9,
        declKind: "type",
      }),
      row({
        role: "type",
        symbol: "types.ts//FactRole/type",
        name: "FactRole",
        file: "types.ts",
        line: 19,
        originFile: "types.ts",
        originSymbol: "FactRole",
      }),
      row({
        role: "type",
        symbol: "b.ts//FactRole/type",
        name: "FactRole",
        file: "b.ts",
        line: 51,
        originFile: "types.ts",
        originSymbol: "FactRole",
      }),
      row({
        role: "type",
        symbol: "b.ts//Other/type",
        name: "Other",
        file: "b.ts",
        line: 4,
        originFile: "types.ts",
        originSymbol: "Other",
      }),
    ];

    assert.deepEqual(
      exportRefs(
        rows,
        "web",
        { file: "types.ts", line: 9 },
        "FactRole",
      ),
      [
        { repo: "web", file: "b.ts", line: 51, role: "type" },
        { repo: "web", file: "types.ts", line: 19, role: "type" },
      ],
    );
  });

  it("keeps an import of the name, including a barrel and a star import", () => {
    const rows: ChainRow[] = [
      row({
        role: "decl",
        symbol: "FactRole",
        name: "FactRole",
        file: "types.ts",
        line: 9,
        declKind: "type",
      }),
    ];

    const files: FileSlice[] = [
      slice("types.ts", {
        exports: { FactRole: { file: "types.ts", line: 9 } },
        in: [
          {
            from: "barrel.ts",
            kind: "reexport",
            specifiers: ["FactRole"],
            line: 1,
          },
          {
            from: "direct.ts",
            kind: "import",
            specifiers: ["FactRole"],
            line: 2,
            nameLine: { FactRole: 2 },
          },
          {
            from: "other.ts",
            kind: "import",
            specifiers: ["Fact"],
            line: 3,
          },
          {
            from: "star.ts",
            kind: "import",
            specifiers: ["*"],
            line: 4,
          },
          {
            from: "far.ts",
            kind: "import",
            specifiers: ["FactRole"],
            line: 1,
            repo: "ui",
          },
        ],
      }),
      slice("barrel.ts", {
        exports: { FactRole: { file: "types.ts", line: 9 } },
        in: [
          {
            from: "app.ts",
            kind: "import",
            specifiers: ["FactRole"],
            line: 8,
          },
        ],
      }),
    ];

    assert.deepEqual(
      exportRefs(
        rows,
        "web",
        { file: "types.ts", line: 9 },
        "FactRole",
        files,
      ),
      [
        { repo: "ui", file: "far.ts", line: 1, role: "import" },
        { repo: "web", file: "app.ts", line: 8, role: "import" },
        { repo: "web", file: "direct.ts", line: 2, role: "import" },
        { repo: "web", file: "star.ts", line: 4, role: "import" },
      ],
    );
  });

  it("returns nothing when the decl is missing", () => {
    const rows: ChainRow[] = [
      row({
        role: "call",
        symbol: "b.js//foo",
        file: "b.js",
        line: 1,
        originFile: "a.js",
        originSymbol: "foo",
      }),
    ];

    assert.deepEqual(
      exportRefs(
        rows,
        "web",
        { file: "a.js", line: 1 },
        "foo",
      ),
      [],
    );
  });

  it("prefers the decl on the showcase line over the same name elsewhere", () => {
    const rows: ChainRow[] = [
      row({
        role: "decl",
        symbol: "fooEarly",
        name: "foo",
        file: "a.js",
        line: 2,
        declKind: "function",
      }),
      row({
        role: "decl",
        symbol: "fooShow",
        name: "foo",
        file: "a.js",
        line: 10,
        declKind: "function",
      }),
      row({
        role: "call",
        symbol: "b.js//early",
        file: "b.js",
        line: 3,
        originFile: "a.js",
        originSymbol: "fooEarly",
      }),
      row({
        role: "call",
        symbol: "b.js//show",
        file: "b.js",
        line: 6,
        originFile: "a.js",
        originSymbol: "fooShow",
      }),
    ];

    assert.deepEqual(
      exportRefs(
        rows,
        "web",
        { file: "a.js", line: 10 },
        "foo",
      ),
      [{ repo: "web", file: "b.js", line: 6, role: "call" }],
    );
  });

  it("reaches a barrel found only via exports when a reexport sits above it", () => {
    const rows: ChainRow[] = [
      row({
        role: "decl",
        symbol: "foo",
        name: "foo",
        file: "a.js",
        line: 1,
        declKind: "function",
      }),
    ];

    const files: FileSlice[] = [
      slice("a.js", {
        exports: { foo: { file: "a.js", line: 1 } },
        in: [
          {
            from: "upper.ts",
            kind: "reexport",
            specifiers: ["foo"],
            line: 1,
          },
        ],
      }),
      slice("upper.ts", {
        exports: { foo: { file: "a.js", line: 1 } },
        in: [
          {
            from: "upper-user.ts",
            kind: "import",
            specifiers: ["foo"],
            line: 2,
          },
        ],
      }),
      slice("barrel.ts", {
        exports: { foo: { file: "a.js", line: 1 } },
        in: [
          {
            from: "app.ts",
            kind: "import",
            specifiers: ["foo"],
            line: 4,
          },
        ],
      }),
    ];

    assert.deepEqual(
      exportRefs(
        rows,
        "web",
        { file: "a.js", line: 1 },
        "foo",
        files,
      ),
      [
        { repo: "web", file: "app.ts", line: 4, role: "import" },
        { repo: "web", file: "upper-user.ts", line: 2, role: "import" },
      ],
    );
  });
});
