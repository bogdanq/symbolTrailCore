/** Кандидатная связь видна и открывается, сохраняя отличие от подтверждённой. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../cli/parse-call";
import { calleesCard } from "./callees";
import { callersCard } from "./callers";
import type { CallersArgs } from "./callers/args";
import { deadCard } from "./dead";
import { findCard } from "./find";
import { candidateCall, withCandidateSources } from "./candidate-fixture";

function opens(text: string): CallersArgs[] {
  return text
    .split("\n")
    .filter((line) => line.trimStart().startsWith("open callers("))
    .map((line) => {
      const call = parseMcpCall(line.trim().slice(5));
      assert.ok(!("error" in call));

      return (call.args.queries as CallersArgs[])[0]!;
    });
}

it("callees and cursor find retain one call and the complete candidate set", async () => {
  await withCandidateSources(async (maps, sql) => {
    const args = { file: "entry.ts", symbol: "host" };
    const text = calleesCard(maps, args);
    assert.equal(calleesCard(sql, args), text);
    assert.match(text, /^calls 2$/m);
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

    assert.equal(opens(text).length, 4);
    assert.doesNotMatch(text, /^definitions/m);

    const selected = { file: "entry.ts", line: 2, column: 9 };
    const find = await findCard(maps, selected);
    assert.equal(await findCard(sql, selected), find);
    assert.match(find, /candidates 2 · union · complete/);
    assert.equal(opens(find).length, 2);
  });
});

it("callers offers candidates without converting a possible use to an exact caller", async () => {
  await withCandidateSources((maps, sql) => {
    const selected = { file: "entry.ts", symbol: "run", line: 2 };
    const text = callersCard(maps, selected);
    assert.equal(callersCard(sql, selected), text);
    assert.match(text, /candidates 2 · union · complete/);
    assert.match(text, /callers 0 · 0 files/);

    const choices = opens(text);
    assert.equal(choices.length, 2);
    const first = callersCard(maps, choices[0]!);
    assert.equal(callersCard(sql, choices[0]!), first);
    assert.match(first, /callers 1 · 1 files/);
    assert.match(first, /possible callers 1/);
    assert.match(first, /selected candidate: relation remains possible/);
    assert.match(first, /possible entry\.ts:2/);
    const second = callersCard(maps, choices[1]!);
    assert.equal(callersCard(sql, choices[1]!), second);
    assert.match(second, /callers 0 · 0 files/);
    assert.match(second, /possible callers 1/);
    assert.equal(candidateCall(maps, "run").origin, undefined);
  });
});

it("library choices preserve external identity, scope and possible caller counters", async () => {
  await withCandidateSources((maps, sql) => {
    const args = { file: "entry.ts", symbol: "parse", line: 3 };
    const choice = callersCard(maps, args);
    assert.equal(callersCard(sql, args), choice);
    const selections = opens(choice);
    assert.equal(selections.length, 2);
    const first = callersCard(maps, selections[0]!);
    assert.equal(callersCard(sql, selections[0]!), first);
    assert.match(first, /source parser@1/);
    assert.match(first, /callers 0 · 0 files/);
    assert.match(first, /possible callers 1/);
    assert.match(first, /relation remains possible/);

    const all = opens(first).find((selection) => selection.more);

    assert.ok(all, first);
    const global = callersCard(maps, all);
    assert.equal(callersCard(sql, all), global);
    assert.match(global, /callers 1 · 1 files/);
    assert.match(global, /possible callers 2/);
    assert.match(global, /possible possible\.ts:1/);

    const second = callersCard(maps, selections[1]!);
    assert.equal(callersCard(sql, selections[1]!), second);
    assert.match(second, /source parser@2/);
    assert.match(second, /callers 0 · 0 files/);
    assert.match(second, /possible callers 1/);
    assert.equal(callersCard(maps, selections[0]!), first);
    assert.equal(candidateCall(maps, "parse").lib, undefined);
  });
});

it("dead marks candidate-only declarations uncertain in address and catalog views", async () => {
  await withCandidateSources((maps, sql) => {
    const args = { file: "targets.ts", symbol: "second" };
    const text = deadCard(maps, args);
    assert.equal(deadCard(sql, args), text);
    assert.match(text, /^second.*uncertain$/m);
    assert.match(text, /prod 0 · test 0/);
    assert.match(text, /possible usages 1/);
    assert.match(text, /possible entry\.ts:2/);

    const catalog = deadCard(sql, { file: "targets.ts" });
    assert.match(catalog, /uncertain 1 · possible usages exist/);
    assert.match(catalog, /second.*uncertain · possible 1/);
  });
});
