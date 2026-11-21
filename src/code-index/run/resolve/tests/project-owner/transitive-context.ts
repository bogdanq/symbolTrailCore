import assert from "node:assert/strict";
import path from "node:path";
import type { TestContext } from "node:test";
import { WarmSlot } from "../../pool/warm-slot.ts";
import type { SemanticContext } from "../../protocol.ts";
import { fixture } from "./fixtures.ts";

export async function transitiveContext(test: TestContext) {
  const f = fixture(
    test,
    {
      leaf: {
        "index.ts":
          "export function make() { return { precise() { return 1; } }; }",
      },
      middle: { "index.ts": 'export { make } from "leaf";' },
      consumer: {
        "index.ts":
          'import { make } from "middle"; export const result = make().precise();',
      },
      unrelated: { "index.ts": "export function untouched() {}" },
    },
    false,
  );

  const delivered: SemanticContext[] = [];
  const original = WarmSlot.prototype.channel;

  test.mock.method(
    WarmSlot.prototype,
    "channel",
    function (this: WarmSlot, ...args: Parameters<WarmSlot["channel"]>) {
      delivered.push(args[0]);

      return original.apply(this, args);
    },
  );

  const result = await f.run();

  const consumer = delivered.find((context) =>
    Object.values(context.projects ?? {}).some((project) =>
      project.roots.includes("consumer"),
    ),
  );

  assert.ok(consumer);

  assert.deepEqual(
    new Set(consumer.snapshots.map((snapshot) => snapshot.name)),
    new Set(["consumer", "middle", "leaf"]),
  );

  assert.deepEqual(
    new Set(Object.keys(consumer.declarations)),
    new Set(["consumer", "middle", "leaf"]),
  );

  assert.ok(
    consumer.sharedFiles!.files.every(
      ([file]) => !file.includes(`${path.sep}unrelated${path.sep}`),
    ),
  );

  const call = result.consumer!["index.ts"]!.facts.find(
    (fact) => fact.role === "call" && fact.name === "precise",
  );

  assert.equal(call?.origin?.repo, "leaf");
  assert.equal(call?.origin?.file, "index.ts");
  assert.ok(call?.origin?.symbol);
}
