import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { it } from "node:test";
import { cardCache } from "../cache/card-cache.ts";
import { runCardRuntime } from "../card-runtime.ts";
import { sourceText } from "../snippet.ts";
import { project, withFiles } from "../facts-query/card/fixture.ts";

it("keeps independent source snapshots when a file changes during a pending card build", () => {
  return withFiles({ "a.js": "old" }, async (root, absolute) => {
    const graph = project({}, root);

    graph.meta.version = "concurrent-prepared-source";
    cardCache.clear();

    let firstRead: () => void = () => {};

    let release: () => void = () => {};

    const started = new Promise<void>((resolve) => {
      firstRead = resolve;
    });

    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const queries = [{ file: "a.js", symbol: "selected" }];

    const first = runCardRuntime(
      graph,
      "context",
      queries,
      async () => {
        const text = sourceText(absolute["a.js"])!;

        firstRead();
        await gate;

        return text;
      },
    );

    await started;
    writeFileSync(absolute["a.js"]!, "new");

    let secondBuilds = 0;

    const second = runCardRuntime(
      graph,
      "context",
      queries,
      () => {
        secondBuilds++;

        return sourceText(absolute["a.js"])!;
      },
    );

    release();

    assert.deepEqual(await Promise.all([first, second]), ["old", "new"]);
    assert.equal(secondBuilds, 1);

    assert.equal(
      await runCardRuntime(
        graph,
        "context",
        queries,
        () => sourceText(absolute["a.js"])!,
      ),
      "new",
    );
  });
});
