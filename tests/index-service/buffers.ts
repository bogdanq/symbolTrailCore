import assert from "node:assert/strict";
import { it } from "node:test";
import {
  createIndexRequest,
  createIndexService,
} from "../../src/code-index/run/service/client.ts";
import { SourceRegistry } from "../../src/code-index/run/service/sources.ts";
import { fixture, MEMORY_BYTES } from "./fixture.ts";
import { profiles, stored, serviceOutput } from "./output.ts";

for (const jobs of [1, 2]) {
  it(
    `reuses source buffers inside one command with ${jobs} jobs and clears them on close`,
    { timeout: 30000 },
    async (test) => {
      const input = fixture(test);
      const sources = new SourceRegistry();

      const service = createIndexService({
        budget: { jobs, memoryBytes: MEMORY_BYTES },
        sources,
      });

      test.after(() => service.close());

      const request = createIndexRequest(
        input.roots,
        "first",
        { cwd: input.directory, writeCatalog: false, blame: false },
      );

      const before = process.env.FILEGRAPH_JOBS;
      const firstOutput = await serviceOutput(service, request);

      const secondOutput = await serviceOutput(service, {
        ...request,
        world: "second",
      });

      assert.equal(process.env.FILEGRAPH_JOBS, before);
      assert.equal(service.stats().sources.misses, 1);
      assert.equal(service.stats().sources.hits, 1);
      assert.equal(service.stats().sources.count, 1);
      const first = profiles(firstOutput, "profile ts ");
      const second = profiles(secondOutput, "profile ts ");
      assert.equal(first.length, 1);
      assert.equal(second.length, 1);
      assert.equal(first[0]!.executor, "threads");
      assert.equal(second[0]!.executor, first[0]!.executor);
      assert.equal(first[0]!.sharedSourceDigest, second[0]!.sharedSourceDigest);
      assert.equal(first[0]!.sharedSourceBytes, sources.stats.bytes);
      assert.equal(second[0]!.sharedSourceBytes, sources.stats.bytes);
      assert.equal(profiles(firstOutput, "profile pipeline ")[0]!.jobs, jobs);

      assert.deepEqual(
        stored(
          input.directory,
          "first",
          input.roots,
        ).facts,
        stored(
          input.directory,
          "second",
          input.roots,
        ).facts,
      );

      await service.close();
      assert.equal(service.stats().sources.bytes, 0);
      assert.equal(service.stats().sources.count, 0);
    },
  );
}
