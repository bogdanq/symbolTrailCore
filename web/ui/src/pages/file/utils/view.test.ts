import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChainRow } from "@/api/chain/types";
import { fileMarks } from "./view.ts";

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
    signature: patch.signature,
  };
}

describe("fileMarks", () => {
  it("keeps the chain row on a decl mark", () => {
    const decl = row({
      role: "decl",
      symbol: "foo",
      file: "a.js",
      line: 2,
      signature: "function foo()",
      declKind: "function",
    });

    const marks = fileMarks(
      [decl],
      "work",
      "web",
      "a.js",
    );

    assert.equal(marks.length, 1);
    assert.equal(marks[0]?.line, 2);
    assert.equal(marks[0]?.tone, "decl");
    assert.equal(marks[0]?.row, decl);
  });

  it("skips a ref and a row from another file", () => {
    const marks = fileMarks(
      [
        row({ role: "ref", symbol: "foo", file: "a.js", line: 3 }),
        row({ role: "call", symbol: "bar", file: "b.js", line: 4 }),
      ],
      "work",
      "web",
      "a.js",
    );

    assert.deepEqual(marks, []);
  });
});
