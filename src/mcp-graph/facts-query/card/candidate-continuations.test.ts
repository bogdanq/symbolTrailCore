/** Большой набор кандидатов и выбранная внешняя цель переживают оба продолжения. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../cli/parse-call";
import { collectDelivery } from "../../context-delivery-fixture";
import { runCardTool } from "../../dispatch";
import { candidateCall, withCandidateSources } from "./candidate-fixture";
import { setCardLimits } from "./shared/limits";

it("keeps candidate openings inside the context card", async () => {
  await withCandidateSources(async (maps, sql) => {
    const query = {
      queries: [
        {
          file: "entry.ts",
          symbol: "host",
          direction: "outgoing",
        },
      ],
    };

    const card = await collectDelivery(
      maps,
      "context",
      query,
    );

    assert.equal(
      await collectDelivery(
        sql,
        "context",
        query,
      ),
      card,
    );

    const line = card
      .split("\n")
      .find((value) => value.trim().startsWith("open context("));

    assert.ok(line, card);
    const open = parseMcpCall(line.trim().slice(5));

    assert.ok(!("error" in open));
    assert.equal(open.tool, "context");

    const [target] = open.args.queries as [{ direction: string; more: string }];

    assert.equal(target.direction, "incoming");
    assert.ok(!("detail" in target));
    assert.match(target.more, /^candidate:/);

    assert.match(
      await collectDelivery(
        maps,
        open.tool,
        open.args,
      ),
      /^incoming \d+ files=\d+$/m,
    );
  });
});

it("delivers every large-set candidate through prepared delivery without inflating calls", async () => {
  await withCandidateSources(
    async (maps, sql) => {
      const query = {
        queries: [{ file: "entry.ts", symbol: "host", direction: "outgoing" }],
      };

      const first = await runCardTool(
        maps,
        "context",
        query,
      );

      assert.ok(first.length <= 16_000);
      assert.match(first, /delivery ·/);

      const full = await collectDelivery(
        maps,
        "context",
        query,
      );

      assert.equal(
        await collectDelivery(
          sql,
          "context",
          query,
        ),
        full,
      );

      assert.match(full, /^outgoing 2$/m);
      assert.match(full, /candidates 60 · intersection · complete/);
      assert.match(full, /OWNER_59/);

      assert.equal(
        full.split("\n").filter((line) => line.includes("open context("))
          .length,
        62,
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
      setCardLimits(maps, { CONTEXT_INCOMING_LIST: 1 });
      setCardLimits(sql, { CONTEXT_INCOMING_LIST: 1 });

      const choices = await runCardTool(
        maps,
        "context",
        { queries: [{ file: "entry.ts", symbol: "parse", line: 3 }] },
      );

      const open = choices
        .split("\n")
        .find((line) => line.trim().startsWith("open context("));

      assert.ok(open);
      const parsed = parseMcpCall(open.trim().slice(5));
      assert.ok(!("error" in parsed));

      const first = await collectDelivery(
        maps,
        parsed.tool,
        parsed.args,
      );

      assert.equal(
        await collectDelivery(
          sql,
          parsed.tool,
          parsed.args,
        ),
        first,
      );

      assert.match(first, /^incoming 3 files=1$/m);
      assert.match(first, /^possible incoming 1$/m);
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
      assert.match(tail, /^incoming 3 files=1$/m);
      assert.match(tail, /^possible incoming 1$/m);
      assert.doesNotMatch(tail, /^selection\b/m);
      assert.doesNotMatch(tail, /possible entry\.ts/);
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
