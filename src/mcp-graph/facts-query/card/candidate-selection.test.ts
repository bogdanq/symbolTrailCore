/** Выбор кандидата не должен молча менять цель; адреса читаются одним пакетом. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../cli/parse-call";
import { observeSql } from "../batch-read/fixture";
import { calleesCard } from "./callees";
import { callersCard } from "./callers";
import type { CallersArgs } from "./callers/args";
import { candidateCall, withCandidateSources } from "./candidate-fixture";

it("rejects a candidate whose saved identity changed before it is opened", async () => {
  await withCandidateSources((maps) => {
    const choices = callersCard(maps, {
      file: "entry.ts",
      symbol: "parse",
      line: 3,
    });

    const open = choices
      .split("\n")
      .find((line) => line.trimStart().startsWith("open callers("));

    assert.ok(open);
    const parsed = parseMcpCall(open.trim().slice(5));
    assert.ok(!("error" in parsed));
    const selection = (parsed.args.queries as CallersArgs[])[0];
    assert.ok(selection);
    const candidates = candidateCall(maps, "parse").targetCandidates;
    assert.ok(candidates);
    candidates.targets.reverse();

    assert.match(callersCard(maps, selection), /Candidate selection changed/);
  });
});

it("loads candidate declarations in a batch through the public callees card", async () => {
  await withCandidateSources((maps, sql) => {
    const db = sql.graphs[0]?.sql?.db;
    assert.ok(db);
    const reads = observeSql(db);
    const query = { file: "entry.ts", symbol: "host" };
    assert.equal(calleesCard(sql, query), calleesCard(maps, query));

    const pointDeclarations = reads.filter((query) =>
      query.includes(
        "f.symbol_id = (SELECT id FROM fact_string WHERE value = ?) AND f.role = 'decl'",
      ),
    );

    assert.equal(pointDeclarations.length, 1);
  });
});
