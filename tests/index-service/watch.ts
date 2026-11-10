import assert from "node:assert/strict";
import { it } from "node:test";
import { closeIndexService } from "../../src/code-index/run/service/client.ts";
import { createIndexer } from "../../src/code-index/run/watch/indexer.ts";
import { fixture } from "./fixture.ts";
import { capture, profiles, stored } from "./output.ts";

it(
  "uses the command-owned service through the default watch wrapper and closes it after work",
  { timeout: 30000 },
  async (test) => {
    const input = fixture(test);
    process.chdir(input.directory);
    const watcher = createIndexer();

    const output = await capture(test, () =>
      watcher.run(
        { roots: input.roots, world: "repo-0" },
        false,
        [],
        () => false,
      ),
    );

    assert.equal(profiles(output, "profile pipeline ").length, 1);

    assert.equal(
      stored(
        input.directory,
        "repo-0",
        input.roots,
      ).files,
      3,
    );

    await closeIndexService();
  },
);
