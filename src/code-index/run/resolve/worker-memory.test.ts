/** Пик исполнителя учитывает ответы файлов, а не только события открытия контекста. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { createResolveProfile } from "./profile.ts";
import { runWorkers } from "./worker-pool.ts";

it("observes growing memory in ready and done messages through the shared dispatcher", async (test) => {
  const previous = process.env.FILEGRAPH_PROFILE;
  process.env.FILEGRAPH_PROFILE = "1";

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_PROFILE;

    else process.env.FILEGRAPH_PROFILE = previous;
  });

  const profile = createResolveProfile()!;

  const output = await runWorkers(
    { snapshots: [], declarations: {} },
    [
      {
        seq: 0,
        name: "app",
        fileId: "entry.ts",
        facts: [],
        imports: new Map(),
        libs: [],
      },
    ],
    1,
    {
      workerURL: new URL(
        "./tests/profile/memory-messages.mjs",
        // @ts-expect-error tsx исполняет исходник как ESM при общем tsconfig CommonJS.
        import.meta.url,
      ),
    },
    undefined,
    profile,
  );

  assert.equal(output.size, 1);
  assert.equal(profile.workerMemory!.length, 1);
  assert.equal(profile.workerMemory![0]!.peakHeapBytes, 8192);
  assert.equal(profile.workerMemory![0]!.peakExternalBytes, 4096);
  assert.deepEqual(profile.workerMemory![0]!.owners, ["app"]);
});
