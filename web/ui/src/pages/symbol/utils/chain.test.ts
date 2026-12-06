import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChainRow } from "@/api/chain/types";
import { buildChain } from "./chain.ts";

function row(
  patch: Pick<ChainRow, "role" | "symbol" | "file"> & Partial<ChainRow>,
): ChainRow {
  return {
    role: patch.role,
    name: patch.name ?? patch.symbol,
    symbol: patch.symbol,
    line: patch.line ?? 1,
    file: patch.file,
    repo: patch.repo ?? "r",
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

function decl(
  symbol: string,
  file: string,
  lineStart: number,
  lineEnd: number,
): ChainRow {
  return row({
    role: "decl",
    symbol,
    file,
    line: lineStart,
    lineStart,
    lineEnd,
    declKind: "function",
  });
}

describe("buildChain", () => {
  it("b ref a call foo, z call foo; write and parent add nothing", () => {
    const rows: ChainRow[] = [
      decl(
        "foo",
        "f.js",
        1,
        4,
      ),
      decl(
        "a",
        "a.js",
        1,
        12,
      ),
      decl(
        "outer",
        "a.js",
        1,
        40,
      ),
      decl(
        "b",
        "b.js",
        1,
        8,
      ),
      decl(
        "z",
        "z.js",
        1,
        6,
      ),
      decl(
        "k",
        "q.js",
        1,
        5,
      ),
      decl(
        "m",
        "q.js",
        1,
        5,
      ),
      decl(
        "lonely",
        "lone.js",
        1,
        3,
      ),
      row({
        role: "call",
        symbol: "a.js//foo/call",
        file: "a.js",
        line: 4,
        originFile: "f.js",
        originSymbol: "foo",
      }),
      row({
        role: "ref",
        symbol: "b.js//a/ref",
        file: "b.js",
        line: 3,
        access: "read",
        originFile: "a.js",
        originSymbol: "a",
        originRepo: "other",
      }),
      row({
        role: "call",
        symbol: "z.js//foo/call",
        file: "z.js",
        line: 2,
        originFile: "f.js",
        originSymbol: "foo",
      }),
      row({
        role: "call",
        symbol: "q.js//foo/call",
        file: "q.js",
        line: 3,
        originFile: "f.js",
        originSymbol: "foo",
      }),
      row({
        role: "ref",
        symbol: "a.js//w/ref",
        file: "a.js",
        line: 5,
        access: "write",
        originFile: "w.js",
        originSymbol: "w",
      }),
      row({
        role: "call",
        symbol: "a.js//p/call",
        file: "a.js",
        line: 6,
        parent: "p",
      }),
      row({
        role: "ref",
        symbol: "a.js//n/ref",
        file: "a.js",
        line: 7,
        originSymbol: "n",
      }),
      row({
        role: "type",
        symbol: "a.js//t/type",
        file: "a.js",
        line: 8,
        originSymbol: "t",
      }),
    ];

    const chain = buildChain(rows, "foo");
    const bySymbol = new Map(chain.nodes.map((node) => [node.symbol, node]));

    assert.deepEqual(chain.nodes.map((node) => node.symbol).sort(), [
      "a",
      "b",
      "foo",
      "k",
      "z",
    ]);

    assert.equal(bySymbol.get("foo")?.depth, 0);
    assert.equal(bySymbol.get("foo")?.role, "decl");
    assert.equal(bySymbol.get("foo")?.file, "f.js");
    assert.equal(bySymbol.get("foo")?.line, 1);
    assert.equal(bySymbol.get("foo")?.originRepo, null);
    assert.equal(bySymbol.get("a")?.depth, 1);
    assert.equal(bySymbol.get("a")?.role, "call");
    assert.equal(bySymbol.get("z")?.depth, 1);
    assert.equal(bySymbol.get("k")?.depth, 1);
    assert.equal(bySymbol.get("b")?.depth, 2);
    assert.equal(bySymbol.get("b")?.role, "ref");
    assert.equal(bySymbol.get("b")?.originRepo, null);
    assert.equal(bySymbol.get("b")?.file, "b.js");
    assert.equal(bySymbol.has("w"), false);
    assert.equal(bySymbol.has("p"), false);
    assert.equal(bySymbol.has("n"), false);
    assert.equal(bySymbol.has("t"), false);
    assert.equal(bySymbol.has("m"), false);
    assert.equal(bySymbol.has("outer"), false);
    assert.equal(bySymbol.has("lonely"), false);

    assert.equal(
      chain.links.some((link) => {
        return link.from === "a" && link.to === "foo" && link.role === "call";
      }),
      true,
    );

    assert.equal(
      chain.links.some((link) => {
        return link.from === "b" && link.to === "a" && link.role === "ref";
      }),
      true,
    );

    assert.equal(
      chain.links.some((link) => {
        return link.from === "z" && link.to === "foo" && link.role === "call";
      }),
      true,
    );

    assert.equal(
      chain.links.some((link) => {
        return link.from === "k" && link.to === "foo" && link.role === "call";
      }),
      true,
    );

    assert.equal(
      chain.links.some((link) => link.from === "outer" || link.from === "m"),
      false,
    );

    assert.equal(
      chain.links.some((link) => link.to === "w" || link.to === "p"),
      false,
    );
  });

  it(
    "cycle a → b → a returns each symbol once",
    { timeout: 2000 },
    () => {
      const rows: ChainRow[] = [
        decl(
          "a",
          "a.js",
          1,
          5,
        ),
        decl(
          "b",
          "b.js",
          1,
          5,
        ),
        row({
          role: "call",
          symbol: "a.js//b/call",
          file: "a.js",
          line: 2,
          originFile: "b.js",
          originSymbol: "b",
        }),
        row({
          role: "call",
          symbol: "b.js//a/call",
          file: "b.js",
          line: 3,
          originFile: "a.js",
          originSymbol: "a",
        }),
      ];

      const chain = buildChain(rows, "a");

      const symbols = chain.nodes.map((node) => node.symbol);

      assert.deepEqual([...symbols].sort(), ["a", "b"]);
      assert.equal(new Set(symbols).size, symbols.length);
      assert.equal(chain.links.length, 2);
    },
  );

  it("stops the chain at the given depth", () => {
    const names = ["a", "b", "c", "d", "e", "f", "g"];
    const rows: ChainRow[] = [];

    for (let index = 0; index < names.length; index += 1) {
      const name = names[index] ?? "";

      rows.push(
        decl(
          name,
          `${name}.js`,
          1,
          4,
        ),
      );
    }

    for (let index = 0; index < names.length - 1; index += 1) {
      const from = names[index] ?? "";
      const to = names[index + 1] ?? "";

      rows.push(
        row({
          role: "call",
          symbol: `${from}.js//${to}/call`,
          file: `${from}.js`,
          line: 2,
          originFile: `${to}.js`,
          originSymbol: to,
        }),
      );
    }

    const chain = buildChain(
      rows,
      "a",
      5,
    );

    const symbols = chain.nodes.map((node) => node.symbol);

    assert.deepEqual([...symbols].sort(), ["a", "b", "c", "d", "e", "f"]);

    assert.equal(
      chain.links.some((link) => link.from === "f" && link.to === "g"),
      false,
    );

    assert.equal(
      buildChain(rows, "a").nodes.some((node) => node.symbol === "g"),
      true,
    );
  });

  it("keeps originRepo on the callee and leaves the caller null", () => {
    const rows: ChainRow[] = [
      decl(
        "a",
        "a.js",
        1,
        6,
      ),
      decl(
        "b",
        "b.js",
        1,
        4,
      ),
      row({
        role: "call",
        symbol: "a.js//b/call",
        file: "a.js",
        line: 2,
        originFile: "b.js",
        originSymbol: "b",
        originRepo: "other",
      }),
    ];

    const chain = buildChain(rows, "a");
    const bySymbol = new Map(chain.nodes.map((node) => [node.symbol, node]));

    assert.equal(bySymbol.get("a")?.originRepo, null);
    assert.equal(bySymbol.get("b")?.originRepo, "other");
  });

  it("falls back to the declaration lines when a usage has no valid offset", () => {
    const caller = row({
      role: "decl",
      symbol: "caller",
      file: "a.js",
      lineStart: 2,
      lineEnd: 4,
    });

    const call = row({
      role: "call",
      symbol: "call",
      file: "a.js",
      line: 3,
      originSymbol: "target",
    });

    const unrelated = row({
      role: "decl",
      symbol: "unrelated",
      file: "a.js",
      lineStart: 5,
      lineEnd: 5,
    });

    const chain = buildChain(
      [
        { ...caller, span_start: 10, span_end: 30 },
        { ...unrelated, span_start: 31, span_end: 32 },
        { ...call, name_start: Number.NaN },
      ],
      "caller",
    );

    assert.deepEqual(chain.links, [
      {
        from: "caller",
        to: "target",
        role: "call",
        site: { name: "call", line: 3 },
      },
    ]);
  });

  it("places a symbol with no decl on the fact file and line", () => {
    const rows: ChainRow[] = [
      decl(
        "a",
        "a.js",
        1,
        8,
      ),
      row({
        role: "call",
        symbol: "a.js//b/call",
        file: "a.js",
        line: 5,
        originFile: "b.js",
        originSymbol: "b",
      }),
    ];

    const chain = buildChain(rows, "a");

    const placed = chain.nodes.find((node) => node.symbol === "b");

    assert.equal(placed?.file, "a.js");
    assert.equal(placed?.line, 5);

    assert.equal(
      chain.nodes.some((node) => node.file === "b.js" && node.line === 5),
      false,
    );
  });
});
