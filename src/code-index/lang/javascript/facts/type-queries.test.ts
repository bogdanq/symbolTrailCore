import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "./extract.ts";

for (const [query, expected] of [
  ["typeof factory", [["factory", undefined]]],
  [
    "typeof factory<Token>",
    [
      ["factory", undefined],
      ["Token", undefined],
    ],
  ],
  [
    "typeof ns.factory",
    [
      ["ns", undefined],
      ["factory", "ns"],
    ],
  ],
  [
    "typeof ns.factory<Token>",
    [
      ["ns", undefined],
      ["factory", "ns"],
      ["Token", undefined],
    ],
  ],
  [
    "typeof ns.nested.factory<Token[]>",
    [
      ["ns", undefined],
      ["nested", "ns"],
      ["factory", "ns.nested"],
      ["Token", undefined],
    ],
  ],
] as const) {
  it(`extracts exact type-query references in ${query}`, () => {
    const code = `type Result = ReturnType<${query}>;`;
    const facts = extractFacts(code, "query.ts").facts;

    const references = facts.filter(
      (fact) => fact.role === "type" && fact.name !== "ReturnType",
    );

    assert.deepEqual(
      references.map((fact) => [fact.name, fact.object]),
      expected,
    );

    for (const reference of references) {
      assert.equal(reference.name_start, code.indexOf(reference.name));

      assert.equal(
        reference.name_end,
        code.indexOf(reference.name) + reference.name.length,
      );
    }

    assert.ok(facts.every((fact) => fact.role !== "call"));
  });
}

for (const extension of ["js", "ts"]) {
  it(`keeps runtime typeof as value references (${extension})`, () => {
    const facts = extractFacts(
      "const result = typeof ns.factory;",
      `query.${extension}`,
    ).facts;

    assert.deepEqual(
      facts
        .filter((fact) => fact.role === "ref")
        .map((fact) => [fact.name, fact.object]),
      [
        ["ns", undefined],
        ["factory", "ns"],
      ],
    );

    assert.ok(facts.every((fact) => fact.role !== "type"));
  });
}
