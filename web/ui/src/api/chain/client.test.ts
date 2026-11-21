import assert from "node:assert/strict";
import { afterEach, it, mock } from "node:test";
import { fetchChainSlice } from "./client.ts";

afterEach(() => mock.restoreAll());

it("accepts object and type parameter declarations in the chain API and rejects unknown kinds", async () => {
  const row = {
    role: "decl",
    name: "anonymous",
    symbol: "objects.js//make/anonymous/object",
    line: 2,
    file: "objects.js",
    repo: "app",
    declKind: "object",
    parent: "objects.js///make/function",
    originFile: null,
    originSymbol: null,
    originRepo: null,
    lineStart: 2,
    lineEnd: 4,
  };

  let body: unknown = [row];

  mock.method(
    globalThis,
    "fetch",
    async () => Response.json(body),
  );

  assert.deepEqual(await fetchChainSlice("world", "app"), [row]);

  const parameter = {
    ...row,
    name: "T",
    symbol: "entry.ts//identity/T/type-parameter",
    file: "entry.ts",
    declKind: "type-parameter",
    parent: "entry.ts///identity/function",
  };

  body = [parameter];

  assert.deepEqual(await fetchChainSlice("world", "app"), [parameter]);
  body = [{ ...row, declKind: "unknown" }];

  await assert.rejects(fetchChainSlice("world", "app"), /срез не разобран/);
});
