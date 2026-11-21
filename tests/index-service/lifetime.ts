import assert from "node:assert/strict";
import { it } from "node:test";
import {
  createIndexRequest,
  createIndexService,
} from "../../src/code-index/run/service/client.ts";
import { SourceRegistry } from "../../src/code-index/run/service/sources.ts";
import {
  sharedBuffers,
  type SharedFiles,
} from "../../src/code-index/ts-runtime/shared-files.ts";
import { fixture, MEMORY_BYTES } from "./fixture.ts";
import { serviceOutput } from "./output.ts";

it(
  "starts a separate source-cache lifetime for another command service instance",
  { timeout: 30000 },
  async (test) => {
    const input = fixture(test);
    const firstSources = new SourceRegistry();
    const secondSources = new SourceRegistry();
    const captured: SharedFiles[] = [];

    for (const sources of [firstSources, secondSources]) {
      const get = sources.get.bind(sources);

      test.mock.method(
        sources,
        "get",
        (plan: Parameters<SourceRegistry["get"]>[0]) => {
          const snapshot = get(plan);
          captured.push(snapshot);

          return snapshot;
        },
      );
    }

    const request = createIndexRequest(
      input.roots,
      "first",
      { cwd: input.directory, writeCatalog: false, blame: false },
    );

    for (const [index, sources] of [firstSources, secondSources].entries()) {
      const service = createIndexService({
        budget: { jobs: 1, memoryBytes: MEMORY_BYTES },
        sources,
      });

      try {
        await serviceOutput(service, { ...request, world: `command-${index}` });

        assert.equal(service.stats().sources.misses, 1);
        assert.equal(service.stats().sources.hits, 0);
      }

      finally {
        await service.close();
      }

      assert.equal(sources.stats.bytes, 0);
    }

    assert.equal(captured.length, 2);
    const firstBuffers = new Set(sharedBuffers(captured[0]!));

    assert.ok(
      sharedBuffers(captured[1]!).every((buffer) => !firstBuffers.has(buffer)),
    );

    assert.equal(captured[0]!.digest, captured[1]!.digest);
  },
);
