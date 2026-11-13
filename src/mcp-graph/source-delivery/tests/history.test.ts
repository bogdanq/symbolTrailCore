import assert from "node:assert/strict";
import { it } from "node:test";
import { SourceDeliverySession } from "../session.ts";
import type { SourceSpan } from "../types.ts";

function sourceSpan(line = 1, file = "a.js"): SourceSpan {
  return {
    start: 0,
    end: 10,
    wholeLine: true,
    lines: [{ absolute: `/project/${file}`, file, hash: "version-a", line }],
  };
}

it("retains sparse source ranges beyond the former session limit", async () => {
  const session = new SourceDeliverySession();

  const sources = Array.from({ length: 8193 }, (_, index) =>
    sourceSpan(index * 2 + 1),
  );

  await session.run(async (history) => {
    history.receiveAll(sources);
  });

  await session.run(async (history) => {
    assert.ok(history.covered(sources[0].lines[0]));
    assert.ok(history.covered(sources[sources.length - 1].lines[0]));
  });
});

it("retains partial delivery progress while other cards are delivered", async () => {
  const session = new SourceDeliverySession();

  const sources = Array.from({ length: 129 }, (_, index) =>
    sourceSpan(1, `file-${index}.js`),
  );

  await session.run(async (history) => {
    for (const [index, source] of sources.entries()) {
      history.receive(
        `card-${index}`,
        [source],
        0,
        5,
      );
    }
  });

  await session.run(async (history) => {
    assert.equal(history.covered(sources[0].lines[0]), false);

    history.receive(
      "card-0",
      [sources[0]],
      5,
      10,
    );

    assert.ok(history.covered(sources[0].lines[0]));
  });
});
