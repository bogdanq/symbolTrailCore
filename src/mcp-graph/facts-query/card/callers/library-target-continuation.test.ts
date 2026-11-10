/** Библиотечная цель переживает транспортные и адресные продолжения. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../../cli/parse-call";
import { collectDelivery } from "../../../context-delivery-fixture";
import { runCardTool } from "../../../dispatch";
import { setCardLimits } from "../shared/limits";
import {
  LIBRARIES,
  NAME,
  SOURCE,
  withLibrarySources,
} from "./library-targets-fixture";

const LONG_SOURCE = SOURCE.replace(
  '"alias"',
  JSON.stringify("a".repeat(1500)),
).replace('"name"', JSON.stringify("b".repeat(1500)));

it("сохраняет область default и all в транспортных и адресных продолжениях", async () => {
  await withLibrarySources(
    { "a.js": LONG_SOURCE, "b.js": LONG_SOURCE },
    async (maps, sql) => {
      setCardLimits(maps, { CALLERS_LIST: 1 });
      setCardLimits(sql, { CALLERS_LIST: 1 });
      const query = { file: "a.js", symbol: NAME, line: 3 };
      const batch = { queries: Array.from({ length: 8 }, () => query) };

      const limited = await runCardTool(
        maps,
        "callers",
        batch,
      );

      assert.ok(limited.length <= 16_000);
      assert.match(limited, /^\[1\]\ndelivery ·/);

      const full = await collectDelivery(
        maps,
        "callers",
        batch,
      );

      assert.equal(
        await collectDelivery(
          sql,
          "callers",
          batch,
        ),
        full,
      );

      const chunk = full.split(/^\[2\]\n/m)[0];
      assert.ok(chunk);
      const first = chunk.replace(/^\[1\]\n/, "");
      assert.match(first, /total 2.*shown 1.*remaining 1/);
      const page = first.match(/^page (.+)$/m);
      assert.ok(page, first);
      const token = page[1];
      assert.ok(token);
      const next = parseMcpCall(token);
      assert.ok(!("error" in next));

      const rest = await collectDelivery(
        maps,
        next.tool,
        next.args,
      );

      assert.equal(
        await collectDelivery(
          sql,
          next.tool,
          next.args,
        ),
        rest,
      );

      assert.match(rest, /total 2.*start 1.*shown 1.*remaining 0.*complete/);

      for (const text of [first, rest]) {
        assert.match(text, /^childForFieldName  a\.js:3:/);
        assert.match(text, /callers 2 · 1 files/);
        assert.match(text, /fanIn 2 · fanOut 0 · testCall 0/);
        assert.doesNotMatch(text, /b\.js/);

        assert.ok(
          text.includes(
            `source tree-sitter · ${NAME} · ${LIBRARIES[0].signature}`,
          ),
        );
      }

      const allBatch = {
        queries: Array.from({ length: 8 }, () => ({ ...query, more: "all" })),
      };

      const allLimited = await runCardTool(
        maps,
        "callers",
        allBatch,
      );

      assert.ok(allLimited.length <= 16_000);
      assert.match(allLimited, /^\[1\]\ndelivery ·/);

      const allFull = await collectDelivery(
        maps,
        "callers",
        allBatch,
      );

      assert.equal(
        await collectDelivery(
          sql,
          "callers",
          allBatch,
        ),
        allFull,
      );

      const allChunk = allFull.split(/^\[2\]\n/m)[0];
      assert.ok(allChunk);
      const all = allChunk.replace(/^\[1\]\n/, "");
      assert.match(all, /^childForFieldName  a\.js:3:/);
      assert.match(all, /callers 4 · 2 files/);
      assert.match(all, /fanIn 4 · fanOut 0 · testCall 0/);
      assert.match(all, /total 4.*shown 4.*remaining 0.*complete/);
      assert.ok(all.includes("b.js"), all);

      assert.ok(
        all.includes(
          `source tree-sitter · ${NAME} · ${LIBRARIES[0].signature}`,
        ),
        all,
      );
    },
  );
});
