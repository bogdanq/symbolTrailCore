/** Кандидатная связь видна и открывается, сохраняя отличие от подтверждённой. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../cli/parse-call";
import { runCardTool } from "../../dispatch";
import { contextCard } from "./context/index.ts";
import type { ContextArgs } from "./context/args";
import { deadCard } from "./dead";
import { candidateCall, withCandidateSources } from "./candidate-fixture";

function opens(text: string): ContextArgs[] {
  return text
    .split("\n")
    .filter((line) => line.trimStart().startsWith("open context("))
    .map((line) => {
      const call = parseMcpCall(line.trim().slice(5));
      assert.ok(!("error" in call));

      return (call.args.queries as ContextArgs[])[0]!;
    });
}

it("context and cursor find retain one call and the complete candidate set", async () => {
  await withCandidateSources(async (maps, sql) => {
    const args = {
      queries: [{ file: "entry.ts", symbol: "host", direction: "outgoing" }],
    };

    const text = await runCardTool(
      maps,
      "context",
      args,
    );

    assert.equal(
      await runCardTool(
        sql,
        "context",
        args,
      ),
      text,
    );

    assert.match(text, /^outgoing 2$/m);
    assert.match(text, /candidates 2 · union · complete.*entry\.ts:2/);
    assert.match(text, /candidates 2 · union · partial.*entry\.ts:3/);

    assert.match(
      text,
      /source parser@1 · parse · parse\(\): void · Parser#parse/,
    );

    assert.match(
      text,
      /source parser@2 · parse · parse\(\): void · Other#parse/,
    );

    assert.equal((text.match(/open context\(/g) ?? []).length, 4);
    assert.doesNotMatch(text, /^definitions/m);

    const query = { queries: [{ file: "entry.ts", line: 2, column: 9 }] };

    const find = await runCardTool(
      maps,
      "find",
      query,
    );

    assert.equal(
      await runCardTool(
        sql,
        "find",
        query,
      ),
      find,
    );

    assert.match(find, /candidates 2 · union · complete/);

    const transitions = find
      .split("\n")
      .filter((line) => line.trim().startsWith("open "));

    assert.equal(transitions.length, 2);

    for (const [index, transition] of transitions.entries()) {
      const call = parseMcpCall(transition.trim().slice(5));
      assert.ok(!("error" in call));

      const text = await runCardTool(
        maps,
        call.tool,
        call.args,
      );

      assert.match(text, /^selected candidate: relation remains possible$/m);

      assert.match(
        text,
        index === 0 ? /^incoming 1 files=1$/m : /^incoming 0 files=0$/m,
      );

      assert.equal(call.tool, "context");

      assert.equal(
        await runCardTool(
          sql,
          call.tool,
          call.args,
        ),
        text,
      );
    }
  });
});

it("context offers candidates without converting a possible use to an exact caller", async () => {
  await withCandidateSources((maps, sql) => {
    const selected = { file: "entry.ts", symbol: "run", line: 2 };
    const text = contextCard(maps, { ...selected, direction: "incoming" });

    assert.equal(
      contextCard(sql, { ...selected, direction: "incoming" }),
      text,
    );

    assert.match(text, /candidates 2 · union · complete/);
    assert.doesNotMatch(text, /^incoming /m);

    const choices = opens(text);
    assert.equal(choices.length, 2);
    const first = contextCard(maps, { ...choices[0]!, direction: "incoming" });

    assert.equal(
      contextCard(sql, { ...choices[0]!, direction: "incoming" }),
      first,
    );

    assert.match(first, /incoming 1 files=1/);
    assert.match(first, /possible incoming 1/);
    assert.match(first, /selected candidate: relation remains possible/);
    assert.match(first, /^ entry\.ts:2:9 call value\.run · union/m);
    const second = contextCard(maps, { ...choices[1]!, direction: "incoming" });

    assert.equal(
      contextCard(sql, { ...choices[1]!, direction: "incoming" }),
      second,
    );

    assert.match(second, /incoming 0 files=0/);
    assert.match(second, /possible incoming 1/);
    assert.equal(candidateCall(maps, "run").origin, undefined);
  });
});

it("library choices preserve external identity, scope and possible caller counters", async () => {
  await withCandidateSources((maps, sql) => {
    const args = { file: "entry.ts", symbol: "parse", line: 3 };
    const choice = contextCard(maps, { ...args, direction: "incoming" });
    assert.equal(contextCard(sql, { ...args, direction: "incoming" }), choice);
    const selections = opens(choice);
    assert.equal(selections.length, 2);

    const first = contextCard(maps, {
      ...selections[0]!,
      direction: "incoming",
    });

    assert.equal(
      contextCard(sql, { ...selections[0]!, direction: "incoming" }),
      first,
    );

    assert.match(first, /source parser@1/);
    assert.match(first, /incoming 0 files=0/);
    assert.match(first, /possible incoming 1/);
    assert.match(first, /relation remains possible/);

    const all = opens(first).find((selection) => selection.more);

    assert.ok(all, first);
    const global = contextCard(maps, { ...all, direction: "incoming" });
    assert.equal(contextCard(sql, { ...all, direction: "incoming" }), global);
    assert.match(global, /incoming 1 files=1/);
    assert.match(global, /possible incoming 2/);
    assert.match(global, /^ possible\.ts:1:\d+ call .* · union/m);

    const second = contextCard(maps, {
      ...selections[1]!,
      direction: "incoming",
    });

    assert.equal(
      contextCard(sql, { ...selections[1]!, direction: "incoming" }),
      second,
    );

    assert.match(second, /source parser@2/);
    assert.match(second, /incoming 0 files=0/);
    assert.match(second, /possible incoming 1/);

    assert.equal(
      contextCard(maps, { ...selections[0]!, direction: "incoming" }),
      first,
    );

    assert.equal(candidateCall(maps, "parse").lib, undefined);
  });
});

it("dead marks candidate-only declarations uncertain in the scoped catalog", async () => {
  await withCandidateSources((maps, sql) => {
    const args = { src: "targets.ts" };
    const catalog = deadCard(maps, args);

    assert.equal(deadCard(sql, args), catalog);
    assert.match(catalog, /uncertain 1 · inspect candidate notes/);
    assert.match(catalog, /second.*uncertain · possible 1/);
  });
});
