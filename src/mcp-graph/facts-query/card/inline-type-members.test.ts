/** Члены inline-типов имеют точные объявления и не смешивают одноимённых владельцев. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap, type Fact } from "../../../code-index/fact-graph";
import { buildFileGraph } from "../../../code-index/file-graph";
import { createJavascriptPack } from "../../../code-index/lang";
import { openIndex, readFactsMap, writeRepo } from "../../../sqlite/store";
import type { QuerySource } from "../../types";
import { graphFromMaps } from "../../load";
import { contextCard } from "./context/index.ts";
import { findCard } from "./index";
import { runCardTool } from "../../dispatch";
import { mapsOf, sqlIndex } from "./context/sql-fixture";
import { withFiles } from "./fixture";

const file = "entry.ts";

const code = `export function first(spec: { run: () => void }) {
  spec.run(); spec.run();
}
export function second({ run }: { run: () => void }) {
  run();
}
export function callback() {}
first({ run: callback }); second({ run: callback });
`;

function inlineMembers(facts: Fact[]) {
  const members = facts.filter(
    (fact) =>
      fact.role === "decl" &&
      fact.declKind === "variable" &&
      fact.name === "run",
  );

  assert.equal(members.length, 2);

  const first = members.find((fact) => fact.line === 1);

  const second = members.find((fact) => fact.line === 4);

  assert.ok(first && second);
  assert.notEqual(first.symbol, second.symbol);
  assert.notEqual(first.parent, second.parent);

  for (const member of members) {
    assert.ok(facts.some((fact) => fact.symbol === member.parent));
  }

  const calls = facts.filter(
    (fact) =>
      fact.role === "call" && fact.object === "spec" && fact.name === "run",
  );

  assert.equal(calls.length, 2);

  for (const call of calls) {
    assert.deepEqual(call.origin, { file, symbol: first.symbol });
    assert.equal(call.originResolution?.target, "contract");
  }

  const keys = facts.filter((fact) => fact.referenceKind === "property-key");

  assert.equal(keys.length, 3);

  assert.deepEqual(
    keys.map((fact) => fact.origin?.symbol).sort(),
    [first.symbol, second.symbol, second.symbol].sort(),
  );

  return { members, first };
}

async function assertMemberCards(
  maps: QuerySource,
  sql: QuerySource,
  members: Fact[],
  first: Fact,
): Promise<void> {
  for (const member of members) {
    const args = { file, symbol: member.symbol };
    const callers = await contextCard(maps, { ...args, direction: "incoming" });

    assert.equal(
      await contextCard(sql, { ...args, direction: "incoming" }),
      callers,
    );

    assert.match(
      callers,
      member === first ? /incoming 3 files=1/ : /incoming 2 files=1/,
    );

    assert.match(
      callers,
      member === first ? /8:\d+ key run/ : /4:\d+ key run[\s\S]*8:\d+ key run/,
    );

    const lineStart = code
      .split("\n")
      .slice(0, member.line - 1)
      .reduce((length, line) => length + line.length + 1, 0);

    const column = code.indexOf("run:", lineStart) - lineStart + 1;
    const findArgs = { file, line: member.line, column, raw: true };
    const found = await findCard(maps, findArgs);
    assert.equal(await findCard(sql, findArgs), found);
    assert.match(found, /points=1/);

    assert.ok(
      found.includes(`${file}:${member.line}:${column} decl run`),
      found,
    );
  }
}

it("согласует context и find inline-членов в свежих maps и SQLite", async () => {
  await withFiles({ [file]: code }, async (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);
    const group = factsMap[file];
    assert.ok(group);
    const facts = group.facts;

    const { members, first } = inlineMembers(facts);

    const maps = graphFromMaps(
      fileMap,
      factsMap,
      { root },
    );

    const db = openIndex(":memory:");

    try {
      writeRepo(
        db,
        "app",
        mapsOf(maps),
        { root, at: "inline-type-members" },
      );

      assert.deepEqual(readFactsMap(db, "app"), factsMap);
      const sql = sqlIndex(db, root);
      maps.meta.version = sql.meta.version;

      await assertMemberCards(
        maps,
        sql,
        members,
        first,
      );

      const query = {
        queries: [{ file, symbol: "first", direction: "outgoing" }],
      };

      const outgoing = await runCardTool(
        maps,
        "context",
        query,
      );

      assert.equal(
        await runCardTool(
          sql,
          "context",
          query,
        ),
        outgoing,
      );

      assert.match(outgoing, /^outgoing 2$/m);
      assert.match(outgoing, /call .* · → /);
      assert.match(outgoing, /2:\d+ 2:\d+ call spec\.run · → run entry\.ts:1:/);
    }

    finally {
      db.close();
    }
  });
});
