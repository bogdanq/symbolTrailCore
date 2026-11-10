import assert from "node:assert/strict";
import { it } from "node:test";
import { assertRuntimeCard } from "../repo-groups/runtime-assertions.ts";
import { withRuntimeFixture } from "../repo-groups/runtime-fixture.ts";

for (const extension of ["js", "ts"] as const) {
  it(`preserves exact empty and whitespace shape filters across public inputs (${extension})`, () =>
    withRuntimeFixture(extension, async (fixture) => {
      const queries = [
        { name: "target", object: "" },
        { name: "target", object: " " },
        { name: "target", form: "" },
        { name: "target", form: " target()" },
        { name: "target", form: "target()", argsCount: 0, isNew: false },
      ];

      const text = await assertRuntimeCard(
        fixture,
        "shape",
        queries,
      );

      const blocks = text.split(/^\[\d+\]\n/gm).slice(1);

      assert.equal(blocks.length, queries.length);

      for (const block of blocks.slice(0, -1)) {
        assert.match(block, /^target  0 calls · 0 files/);

        assert.match(
          block,
          /total 0 · start 0 · shown 0 · remaining 0 · complete/,
        );

        assert.doesNotMatch(block, /^page /m);
      }

      const selected = blocks[blocks.length - 1]!;

      assert.match(selected, /^target  9 calls · 6 files/);
      assert.match(selected, /argsCount 0.*isNew false/);
    }));
}
