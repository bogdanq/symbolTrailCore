import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { runCardTool } from "../../../dispatch.ts";
import { withSqlGraph } from "../../batch-read/fixture.ts";
import { performanceGraph } from "../../sql-performance/fixture.ts";
import { decl, fact } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";

for (const exported of [true, false]) {
  it(`map preserves exact targets for ${exported ? "exported" : "private"} declarations`, async () => {
    const file = "area/target.js";

    const target = decl(
      file,
      "run",
      1,
    );

    const calls = (caller: string) =>
      [target.symbol, `${file}/Other//run/method`, undefined].map(
        (symbol, index) =>
          fact(
            caller,
            "call",
            "run",
            index + 1,
            { origin: { file, ...(symbol ? { symbol } : {}) } },
          ),
      );

    const graph = performanceGraph({
      [file]: { facts: [target], ...(exported ? { exports: ["run"] } : {}) },
      "area/inside.js": calls("area/inside.js"),
      "outside.js": calls("outside.js"),
    });

    await withSqlGraph(graph, async ({ index }) => {
      const cards = await Promise.all(
        [graph, index].map((source) =>
          runCardTool(
            source,
            "map",
            { queries: [{ prefix: "area" }] },
          ),
        ),
      );

      assert.equal(cards[0], cards[1]);

      for (const card of cards) {
        assert.match(card, /doors 1 of 1/);
        assert.match(card, /inside 1 of 1/);

        assert.equal(
          card.match(/fanIn 2/g)?.length,
          2,
          card,
        );

        assert.doesNotMatch(card, /fanIn 3/);
      }
    });
  });
}

it("map rejects a scoped continuation without its selected area", async () => {
  const file = "area/target.js";

  const targets = ["first", "second"].map((name, index) =>
    decl(
      file,
      name,
      index + 1,
    ),
  );

  const graph = performanceGraph({
    [file]: targets,
    "outside.js": targets.map((target, index) =>
      fact(
        "outside.js",
        "call",
        target.name,
        index + 1,
        { origin: { file, symbol: target.symbol } },
      ),
    ),
  });

  setCardLimits(graph, { MAP_DOORS: 1 });

  const first = await runCardTool(
    graph,
    "map",
    { queries: [{ prefix: "area" }] },
  );

  const page = first.split("\n").find((line) => line.startsWith("page "));

  assert.ok(page, first);

  const call = parseMcpCall(page.slice("page ".length));

  assert.ok(!("error" in call), page);

  const selection = (
    call.args.queries as { prefix: string; more: string }[]
  )[0]!;

  const fields = selection.more.split(".");
  fields[3] = Buffer.from("doors").toString("base64url");

  const invalid = await runCardTool(
    graph,
    "map",
    { queries: [{ ...selection, more: fields.join(".") }] },
  );

  assert.match(invalid, /^invalid-input:/);
});
