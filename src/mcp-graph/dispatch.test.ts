import { it } from "node:test";
import assert from "node:assert/strict";
import { TOOL_NAMES, runCardToolLoaded } from "./dispatch";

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
