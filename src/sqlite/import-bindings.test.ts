/** Импортные объявления и точные обратные связи сохраняются при записи разрешения. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  readLibs,
  readRepo,
  sqlAreaFacts,
  sqlBindingDeclarations,
  sqlDeclarations,
  sqlDeclBySymbol,
  sqlFactsByBinding,
  sqlFactsByOrigin,
  sqlFactsOfFile,
  sqlFileDeclarations,
  sqlNamedDeclarations,
  sqlRelatedFacts,
  sqlUnusedDecls,
  writeRepo,
} from "./store.ts";
import {
  cardOf,
  importBindingFixture,
  localImportMaps,
} from "./import-bindings.support.ts";

for (const resolveOnly of [false, true]) {
  const mode = resolveOnly ? "resolve-only" : "full";

  it(`сохраняет импортные метаданные и карточки в snapshot (${mode})`, (t) => {
    const { db, maps, libs } = importBindingFixture(t, resolveOnly);
    const snapshot = readRepo(db, "app");
    assert.ok(snapshot);
    const actual = snapshot.factsMap["a.ts"];
    const expected = maps.factsMap["a.ts"];
    assert.ok(actual);
    assert.ok(expected);

    assert.deepEqual(
      actual.facts.map((fact) => ({
        name: fact.name,
        importBinding: fact.importBinding,
        binding: fact.binding,
        card: cardOf(fact, snapshot.libs),
      })),
      expected.facts.map((fact) => ({
        name: fact.name,
        importBinding: fact.importBinding,
        binding: fact.binding,
        card: cardOf(fact, libs),
      })),
    );
  });

  it(`согласует карточки пакетных чтений объявлений (${mode})`, (t) => {
    const { db, sql, declarations, libs } = importBindingFixture(
      t,
      resolveOnly,
    );

    const targets = declarations.map((fact) => ({
      repo: "app",
      file: "a.ts",
      name: fact.name,
      symbol: fact.symbol,
    }));

    const reads = [
      sqlFileDeclarations(db, [{ repo: "app", file: "a.ts" }]),
      sqlBindingDeclarations(db, [{ repo: "app", file: "a.ts" }]),
      sqlDeclarations(db, targets),
      sqlNamedDeclarations(db, targets),
      sqlAreaFacts(sql, "a.ts"),
    ];

    const storedLibraries = readLibs(db, "app");

    for (const rows of reads) {
      assert.deepEqual(
        rows.map((row) => row.fact),
        declarations,
      );

      for (const { fact } of rows) {
        assert.deepEqual(cardOf(fact, storedLibraries), cardOf(fact, libs));
      }
    }
  });

  it(`возвращает точечное объявление и факты файла (${mode})`, (t) => {
    const { sql, declarations, maps } = importBindingFixture(t, resolveOnly);
    const declaration = declarations[0];
    const expected = maps.factsMap["a.ts"];
    assert.ok(declaration);
    assert.ok(expected);

    assert.deepEqual(
      sqlDeclBySymbol(
        sql,
        "a.ts",
        declaration.symbol,
      ),
      declaration,
    );

    assert.deepEqual(sqlFactsOfFile(sql, "a.ts"), expected.facts);
  });

  it(`сохраняет обратные привязки ref/type/call и unused (${mode})`, (t) => {
    const { db, declarations, uses } = importBindingFixture(t, resolveOnly);

    for (const declaration of declarations) {
      const expected = uses.filter(
        (fact) => fact.binding?.symbol === declaration.symbol,
      );

      assert.deepEqual(
        sqlFactsByBinding(
          db,
          "app",
          declaration.symbol,
        ).map((row) => row.fact),
        expected,
      );

      const related = sqlRelatedFacts(
        db,
        [{ repo: "app", symbol: declaration.symbol }],
        true,
      )[0];

      assert.ok(related);

      assert.deepEqual(
        related.binding.map((row) => row.fact),
        expected,
      );
    }

    assert.deepEqual(
      sqlUnusedDecls(
        db,
        "app",
        ["a.ts"],
        true,
      ).hits.map((fact) => fact.name),
      ["unusedDefault"],
    );
  });
}

it("возвращает импортное объявление как точный промежуточный origin", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const { maps, provider, imported, use } = localImportMaps();

  writeRepo(
    db,
    "app",
    maps,
    { root: "/app", at: "test" },
  );

  assert.deepEqual(
    sqlFactsByOrigin(
      db,
      "app",
      provider.symbol,
    ).map((row) => row.fact),
    [imported, use],
  );

  const related = sqlRelatedFacts(
    db,
    [{ repo: "app", symbol: provider.symbol }],
    true,
  )[0];

  assert.ok(related);

  assert.deepEqual(
    related.origin.map((row) => row.fact),
    [imported, use],
  );
});
