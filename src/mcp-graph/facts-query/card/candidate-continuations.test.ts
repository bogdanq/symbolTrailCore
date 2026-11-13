/** Большой набор кандидатов и выбранная внешняя цель переживают оба продолжения. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../cli/parse-call";
import { collectDelivery } from "../../context-delivery-fixture";
import { runCardTool } from "../../dispatch";
import { calleesCard } from "./callees";
import { callersCard } from "./callers";
import type { CallersArgs } from "./callers/args";
import { candidateCall, withCandidateSources } from "./candidate-fixture";
import { setCardLimits } from "./shared/limits";

it("delivers every large-set candidate through prepared delivery without inflating calls", async () => {
  await withCandidateSources(
    async (maps, sql) => {
      const query = { queries: [{ file: "entry.ts", symbol: "host" }] };

      const first = await runCardTool(
        maps,
        "callees",
        query,
      );

      assert.ok(first.length <= 16_000);
      assert.match(first, /delivery ·/);

      const full = await collectDelivery(
        maps,
        "callees",
        query,
      );

      assert.equal(
        await collectDelivery(
          sql,
          "callees",
          query,
        ),
        full,
      );

      assert.match(full, /^calls=2$/m);
      assert.match(full, /candidates 60 · intersection · complete/);
      assert.match(full, /OWNER_59/);

      assert.equal(
        full.split("\n").filter((line) => line.includes("open callers("))
          .length,
        62,
      );

      assert.equal(
        calleesCard(maps, query.queries[0]!).includes("OWNER_59"),
        true,
      );
    },
    (maps) => {
      const targets = Array.from({ length: 60 }, (_, index) => {
        const i = maps.libs!.length;

        maps.libs!.push({
          pkg: "large",
          name: `run${index}`,
          signature: `run${index}(value: "${"x".repeat(500)}"): void`,
          symbol: `OWNER_${index}`,
        });

        return {
          kind: "library" as const,
          lib: { pkg: "large", name: `run${index}`, i },
        };
      });

      candidateCall(maps, "run").targetCandidates = {
        reason: "intersection",
        complete: true,
        targets,
      };
    },
  );
});

it("keeps selected library candidate, scope and possible count on an address continuation", async () => {
  await withCandidateSources(
    async (maps, sql) => {
      setCardLimits(maps, { CALLERS_LIST: 1 });
      setCardLimits(sql, { CALLERS_LIST: 1 });

      const choices = callersCard(maps, {
        file: "entry.ts",
        symbol: "parse",
        line: 3,
      });

      const open = choices
        .split("\n")
        .find((line) => line.trim().startsWith("open callers("));

      assert.ok(open);
      const parsed = parseMcpCall(open.trim().slice(5));
      assert.ok(!("error" in parsed));
      const args = (parsed.args.queries as CallersArgs[])[0]!;

      const first = await collectDelivery(
        maps,
        "callers",
        { queries: [args] },
      );

      assert.equal(
        await collectDelivery(
          sql,
          "callers",
          { queries: [args] },
        ),
        first,
      );

      assert.match(first, /callers=3 files=1/);
      assert.match(first, /possible callers 1/);
      assert.match(first, /selection "candidate:[^"]+" 0\+1\/3 partial/m);
      const page = first.match(/^page (.+)$/m);
      assert.ok(page, first);
      const next = parseMcpCall(page[1]!);
      assert.ok(!("error" in next));

      const tail = await collectDelivery(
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
        tail,
      );

      assert.match(tail, /source parser@1/);
      assert.match(tail, /callers=3 files=1/);
      assert.match(tail, /possible callers 1/);
      assert.doesNotMatch(tail, /^selection\b/m);
      assert.doesNotMatch(tail, /possible entry\.ts/);
      assert.match(tail, /relation remains possible/);
    },
    (maps) => {
      for (const fact of maps.factsMap["entry.ts"]!.facts) {
        if (fact.role !== "call" || fact.name !== "parse" || fact.line <= 4)
          continue;

        delete fact.targetCandidates;
        fact.lib = { pkg: "parser", name: "parse", i: 0 };
      }
    },
    {
      "entry.ts":
        "function host(value) {\n  value.run();\n  value.parse();\n}\nactual.parse();\nactual.parse();\nactual.parse();\n",
    },
  );
});
