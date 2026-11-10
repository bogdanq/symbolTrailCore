/** SQL-срез карты ограничен объявлениями и входящими вызовами области. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../dispatch.ts";
import { withSqlGraph } from "../batch-read/fixture.ts";
import { decl, fact } from "../card/fixture.ts";
import { performanceGraph } from "./fixture.ts";

it("reads only map area declarations and incoming calls without loading every fact file", async () => {
  const target = decl(
    "src/area.js",
    "target",
    1,
  );

  const graph = performanceGraph({
    "src/area.js": { facts: [target], exports: ["target"] },
    ...Object.fromEntries(
      Array.from({ length: 220 }, (_, index) => {
        const file = `src/other${index}.js`;

        return [
          file,
          [
            fact(
              file,
              "call",
              "target",
              1,
              {
                origin: { file: "src/area.js", symbol: target.symbol },
              },
            ),
          ],
        ];
      }),
    ),
  });

  graph.repo = "app";

  await withSqlGraph(graph, async ({ index, reads }) => {
    const args = { queries: [{ prefix: "src/area.js" }] };

    const expected = await runCardTool(
      graph,
      "map",
      args,
    );

    assert.equal(
      await runCardTool(
        index,
        "map",
        args,
      ),
      expected,
    );

    assert.match(expected, /220/);
    assert.ok(reads.length <= 5, `${reads.length} SQL executions`);
  });
});
