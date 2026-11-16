/** Очистка словаря и адресные чтения используют точечные SQL-индексы. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { observeSql } from "../mcp-graph/facts-query/batch-read/fixture.ts";
import {
  openIndex,
  sqlTypeRelations,
  sqlUnusedDecls,
  writeRepo,
} from "./store.ts";
import {
  planFixture,
  queryPlan,
  addressReadCases,
  READ_INDEX_FIELDS,
} from "./test/address-plans.ts";

it("очищает только неиспользуемую часть словаря и проверяет FK без сканирования фактов", () => {
  const db = openIndex(":memory:");

  try {
    writeRepo(
      db,
      "app",
      planFixture().maps,
      { root: "/app", at: "one", configuration: {} },
    );

    const plan = queryPlan(
      db,
      "DELETE FROM fact_string INDEXED BY fact_string_unused WHERE refs = 0",
    );

    assert.ok(
      plan.some((step) => step.includes("fact_string_unused")),
      plan.join("\n"),
    );

    const foreignKeys = plan.filter((step) => step.includes("fact_data"));

    assert.ok(
      foreignKeys.length > 0,
      "План должен включать проверку внешних ключей",
    );

    assert.ok(
      foreignKeys.every((step) => step.startsWith("SEARCH fact_data ")),
      foreignKeys.join("\n"),
    );
  }

  finally {
    db.close();
  }
});

it("сохраняет точечные планы чтения после перестановки словарных ID в индексах", () => {
  const db = openIndex(":memory:");
  const { maps, symbol } = planFixture();

  try {
    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "one", configuration: {} },
    );

    const reads = observeSql(db);

    const cases = addressReadCases(db, symbol);

    for (const entry of cases) {
      const result = entry.run();

      assert.ok(Array.isArray(result) ? result.length > 0 : result);
      const sql = reads[reads.length - 1]!;

      const plan = queryPlan(
        db,
        sql,
        entry.parameters,
      );

      assert.ok(
        plan.some(
          (step) =>
            step.includes(entry.index) &&
            step.startsWith("SEARCH ") &&
            step.includes(`${READ_INDEX_FIELDS[entry.index]}=?`),
        ),
        `${entry.index}\n${plan.join("\n")}`,
      );
    }
  }

  finally {
    db.close();
  }
});

it("читает членов и потребителей типа по числовым адресным индексам", () => {
  const db = openIndex(":memory:");
  const { maps, symbol, typeSymbol } = planFixture();

  try {
    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "one", configuration: {} },
    );

    const reads = observeSql(db);

    const relations = sqlTypeRelations(db, [
      { repo: "app", symbol: typeSymbol, name: "Host" },
    ]);

    assert.equal(relations.length, 1);

    assert.deepEqual(
      relations[0]!.members.map((member) => member.fact.name),
      ["save"],
    );

    assert.deepEqual(relations[0]!.parents, [{ repo: "app", symbol }]);
    assert.equal(reads.length, 2);
    const [members, parents] = reads;

    const memberPlan = queryPlan(
      db,
      members!,
      ["app", typeSymbol],
    );

    const parentPlan = queryPlan(
      db,
      parents!,
      ["app", typeSymbol, "Host"],
    );

    assert.ok(
      memberPlan.some((step) =>
        step.includes(
          "SEARCH f USING INDEX fact_parent (parent_id=? AND repo=?)",
        ),
      ),
      memberPlan.join("\n"),
    );

    assert.ok(
      parentPlan.some((step) =>
        step.includes(
          "SEARCH f USING INDEX fact_origin (origin_symbol_id=? AND origin_home=?)",
        ),
      ),
      parentPlan.join("\n"),
    );
  }

  finally {
    db.close();
  }
});

it("проверяет использование объявлений адресными коррелированными поисками", () => {
  const db = openIndex(":memory:");
  const { maps } = planFixture();

  try {
    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "one", configuration: {} },
    );

    const reads = observeSql(db);

    const result = sqlUnusedDecls(
      db,
      "app",
      ["a.ts"],
      false,
    );

    assert.ok(result.hits.some((hit) => hit.name === "derived"));

    assert.ok(
      result.hits.every((hit) => hit.name !== "target" && hit.name !== "Host"),
    );

    assert.equal(reads.length, 1);
    const sql = reads[0]!;

    const plan = queryPlan(
      db,
      sql,
      ["app", JSON.stringify(["a.ts"])],
    );

    const addresses = [
      "fact_symbol_role (symbol_id=? AND repo=?",
      "fact_origin (origin_symbol_id=? AND origin_home=?)",
      "fact_binding (binding_symbol_id=?",
      "fact_overrides (overrides_id=? AND repo=?)",
    ];

    for (const address of addresses) {
      assert.ok(
        plan.some(
          (step) =>
            step.startsWith("SEARCH ") &&
            step.includes(`USING INDEX ${address}`),
        ),
        `${address}\n${plan.join("\n")}`,
      );
    }

    assert.ok(plan.includes("MATERIALIZE imported_targets"), plan.join("\n"));

    assert.equal(
      plan.filter((step) =>
        step.startsWith(
          "SEARCH e USING INDEX file_edge_target (<expr>=? AND to_file=? AND kind=?)",
        ),
      ).length,
      2,
      plan.join("\n"),
    );

    assert.ok(
      plan.some((step) =>
        step.startsWith(
          "SEARCH x USING INDEX export_decl_target (decl_file=? AND repo=?)",
        ),
      ),
      plan.join("\n"),
    );
  }

  finally {
    db.close();
  }
});
