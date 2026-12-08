/** Выбор кандидата не должен молча менять цель; адреса читаются одним пакетом. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../cli/parse-call";
import { observeSql } from "../batch-read/fixture";
import { runCardTool } from "../../dispatch";
import { contextCard } from "./context/index.ts";
import type { ContextArgs } from "./context/args";
import { candidateCall, withCandidateSources } from "./candidate-fixture";

it("rejects a candidate whose saved identity changed before it is opened", async () => {
  await withCandidateSources((maps) => {
    const choices = contextCard(maps, {
      direction: "incoming",
      file: "entry.ts",
      symbol: "parse",
      line: 3,
    });

    const open = choices
      .split("\n")
      .find((line) => line.trimStart().startsWith("open context("));

    assert.ok(open);
    const parsed = parseMcpCall(open.trim().slice(5));
    assert.ok(!("error" in parsed));
    const selection = (parsed.args.queries as ContextArgs[])[0];
    assert.ok(selection);
    const candidates = candidateCall(maps, "parse").targetCandidates;
    assert.ok(candidates);
    candidates.targets.reverse();

    assert.match(
      contextCard(maps, { ...selection, direction: "incoming" }),
      /Candidate selection changed/,
    );
  });
});

it("loads candidate declarations in a batch through the public context card", async () => {
  await withCandidateSources(async (maps, sql) => {
    const db = sql.graphs[0]?.sql?.db;
    assert.ok(db);
    const reads = observeSql(db);

    const args = {
      queries: [{ file: "entry.ts", symbol: "host", direction: "outgoing" }],
    };

    assert.equal(
      await runCardTool(
        sql,
        "context",
        args,
      ),
      await runCardTool(
        maps,
        "context",
        args,
      ),
    );

    const pointDeclarations = reads.filter((query) =>
      query.includes(
        "f.symbol_id = (SELECT id FROM fact_string WHERE value = ?) AND f.role = 'decl'",
      ),
    );

    assert.equal(pointDeclarations.length, 1);
  });
});
