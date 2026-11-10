import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runCardTool } from "../dispatch";
import { parseMcpCall } from "./parse-call";
import { sample } from "../facts-query/fixtures.ts";

describe("mcp console call", () => {
  it("find({ queries: [{ name: foo }] }) lists decl in a.js and c.js", async () => {
    const call = parseMcpCall('find({ queries: [{ name: "foo" }] })');
    assert.equal("tool" in call, true);

    if (!("tool" in call)) return;

    assert.equal(call.tool, "find");

    const text = await runCardTool(
      sample(),
      call.tool,
      call.args,
    );

    assert.ok(text.includes("a.js"), text);
    assert.ok(text.includes("c.js"), text);
  });

  it("callers({ queries: [{ file, symbol }] }) names call foo in b.js", async () => {
    const call = parseMcpCall(
      'callers({ queries: [{ file: "a.js", symbol: "foo" }] })',
    );

    assert.equal("tool" in call, true);

    if (!("tool" in call)) return;

    assert.equal(call.tool, "callers");

    const text = await runCardTool(
      sample(),
      call.tool,
      call.args,
    );

    assert.ok(text.includes("foo  a.js:1"), text);
    assert.ok(text.includes("b.js"), text);
    assert.ok(!text.includes("c.js"), text);
  });

  it("tools/call JSON is the same find", async () => {
    const call = parseMcpCall(
      '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"find","arguments":{"queries":[{"name":"foo"}]}}}',
    );

    assert.equal("tool" in call, true);

    if (!("tool" in call)) return;

    const text = await runCardTool(
      sample(),
      call.tool,
      call.args,
    );

    assert.ok(text.includes("a.js"), text);
  });

  it("cycles() has empty args", async () => {
    const call = parseMcpCall("cycles()");
    assert.deepEqual(call, { tool: "cycles", args: {} });
  });

  it("rejects malformed arguments instead of converting them to a valid empty query", () => {
    for (const args of [null, [], "queries", 1]) {
      const call = parseMcpCall(
        JSON.stringify({
          method: "tools/call",
          params: { name: "cycles", arguments: args },
        }),
      );

      assert.deepEqual(call, { error: "JSON: arguments должен быть объектом" });
    }

    assert.deepEqual(
      parseMcpCall('{"method":"tools/call","params":{"name":"cycles"}}'),
      { tool: "cycles", args: {} },
    );
  });
});
