import { it } from "node:test";
import assert from "node:assert/strict";
import {
  TOOL_NAMES,
  runCardTool,
  runCardToolLoaded,
  type ToolName,
} from "./dispatch";
import { sample } from "./facts-query/fixtures";

it("executes the parsed snapshot without rereading the original input", async () => {
  let reads = 0;

  const query = {
    get name() {
      reads++;

      return reads === 1 ? "foo" : "missing";
    },
  };

  const result = await runCardTool(
    sample(),
    "find",
    { queries: [query] },
  );

  assert.match(result, /foo/);
  assert.equal(reads, 1);
});

it("preserves empty optional strings and empty semantic queries for every tool", async () => {
  const graph = sample();

  const cases: [ToolName, Record<string, unknown>, Record<string, unknown>][] =
    [
      ["callers", { file: "a.js" }, { symbol: " ", more: " " }],
      ["callees", { file: "a.js", symbol: "foo" }, { more: " " }],
      [
        "find",
        { name: "foo", raw: false },
        { file: " ", issue: " ", sha: " " },
      ],
      ["find", { q: "" }, { name: " " }],
      ["cycles", {}, { file: " " }],
      ["dead", { src: "a.js" }, { more: " " }],
      ["review", { files: ["missing.js"] }, {}],
      ["map", { prefix: "a" }, { more: " " }],
      ["map", { q: "" }, { prefix: " " }],
    ];

  for (const [name, query, empty] of cases) {
    const expected = await runCardTool(
      graph,
      name,
      { queries: [query] },
    );

    const result = await runCardTool(
      graph,
      name,
      { queries: [{ ...query, ...empty, repo: " " }] },
    );

    assert.equal(
      result,
      expected,
      name,
    );
  }
});

it("preserves duplicate queries at every batch size from one to eight", async () => {
  for (let size = 1; size <= 8; size++) {
    const result = await runCardTool(
      sample(),
      "find",
      { queries: Array.from({ length: size }, () => ({ name: "missing" })) },
    );

    const expected = Array.from({ length: size }, (_, index) =>
      size === 1 ? "no-name" : `[${index + 1}]\nno-name`,
    ).join("\n\n");

    assert.equal(result, expected);
  }
});

it("rejects empty delivery continuations before loading the index", async () => {
  for (const more of ["", " "]) {
    for (const [name, query] of [
      ["cycles", {}],
      ["review", { files: ["a.js"] }],
    ] as const) {
      const result = await runCardToolLoaded(name, {
        queries: [{ ...query, more }],
      });

      assert.match(String(result), /^invalid-input: queries\[0\]: more:/);
    }
  }
});

it("rejects a command outside the catalog before loading an index", async () => {
  const result = await runCardToolLoaded("__unsupported__", { queries: [{}] });

  assert.equal(
    result,
    `Неизвестный tool: __unsupported__. Есть: ${TOOL_NAMES.join(", ")}`,
  );
});

it("rejects removed Graph commands through the shared loaded entry", async () => {
  for (const name of ["context", "source", "explore", "memory", "task"]) {
    const result = await runCardToolLoaded(name, { queries: [{}] });

    assert.ok(typeof result === "string");
    assert.match(result, /^Неизвестный tool:/);
  }
});
