/** Область dead/map ограничивает адресный поиск до проверки и декодирования фактов. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  sqlAreaFacts,
  sqlBindingDeclarations,
  sqlFileDeclarations,
  sqlUnusedDecls,
  writeRepo,
  type IndexDb,
} from "./store.ts";
import { planFixture } from "./test/address-plans.ts";

function observePlans(db: IndexDb): string[][] {
  const prepare = db.prepare.bind(db);
  const plans: string[][] = [];

  db.prepare = ((sql: string) => {
    const statement = prepare(sql);
    const all = statement.all.bind(statement);

    statement.all = (...parameters: unknown[]) => {
      const rows = prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...parameters) as {
        detail: string;
      }[];

      plans.push(rows.map((row) => row.detail));

      return all(...parameters);
    };

    return statement;
  }) as typeof db.prepare;

  return plans;
}

it("читает пакет объявлений по file_id до декодирования fact", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());

  writeRepo(
    db,
    "app",
    planFixture().maps,
    { root: "/app", at: "one" },
  );

  const plans = observePlans(db);

  const files = [
    { repo: "app", file: "a.ts" },
    { repo: "app", file: "missing.ts" },
  ];

  assert.ok(sqlFileDeclarations(db, files).length > 0);
  sqlBindingDeclarations(db, files);

  for (const plan of plans.slice(0, 2)) {
    assert.ok(
      plan.some((step) =>
        step.includes(
          "SEARCH hit USING INDEX fact_file_line (repo=? AND file_id=?)",
        ),
      ),
      plan.join("\n"),
    );
  }
});

it("ищет dead внутри выбранных file_id до коррелированных проверок использования", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());

  writeRepo(
    db,
    "app",
    planFixture().maps,
    { root: "/app", at: "one" },
  );

  const plans = observePlans(db);

  const result = sqlUnusedDecls(
    db,
    "app",
    ["a.ts"],
    false,
  );

  assert.ok(result.hits.some((hit) => hit.name === "derived"));
  const plan = plans[0]!;

  assert.ok(
    plan.some((step) =>
      step.includes(
        "SEARCH f USING INDEX fact_file_line (repo=? AND file_id=?)",
      ),
    ),
    plan.join("\n"),
  );
});

it("читает объявления map по file_id, а входящие вызовы по origin_file_id", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());

  writeRepo(
    db,
    "app",
    planFixture().maps,
    { root: "/app", at: "one" },
  );

  const plans = observePlans(db);
  const result = sqlAreaFacts({ db, repo: "app" }, "a.ts");
  assert.equal(result.filter((row) => row.fact.role === "call").length, 1);
  const plan = plans[0]!;

  for (const address of [
    "fact_file_line (repo=? AND file_id=?)",
    "fact_origin_file (origin_file_id=?)",
  ]) {
    assert.ok(
      plan.some((step) => step.includes(`SEARCH hit USING INDEX ${address}`)),
      plan.join("\n"),
    );
  }
});
