/** Члены enum получают точные объявления и сохраняют факты инициализаторов. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "./extract.ts";

for (const [name, declaration, members] of [
  [
    "numeric",
    "enum Numeric { Zero, Explicit = 4, Next, }",
    [
      ["Zero", "Zero"],
      ["Explicit", "Explicit = 4"],
      ["Next", "Next"],
    ],
  ],
  [
    "string-valued",
    'enum Text { Ready = "ready", }',
    [["Ready", 'Ready = "ready"']],
  ],
  ["const", "const enum Constant { Ready = 1, }", [["Ready", "Ready = 1"]]],
  [
    "quoted names",
    `enum Quoted { "quoted-key" = "value", 'single-key' = 2, }`,
    [
      ["quoted-key", '"quoted-key" = "value"'],
      ["single-key", "'single-key' = 2"],
    ],
  ],
] as const) {
  it(`extracts ${name} enum members with exact spans and enum parents`, () => {
    const code = `const unicode = "😀";\n${declaration}`;
    const facts = extractFacts(code, "enum.ts").facts;

    const owner = facts.find(
      (fact) => fact.role === "decl" && fact.declKind === "type",
    );

    assert.ok(owner);

    for (const [memberName, expression] of members) {
      const declarations = facts.filter(
        (fact) => fact.role === "decl" && fact.name === memberName,
      );

      assert.equal(
        declarations.length,
        1,
        memberName,
      );

      const member = declarations[0];
      const start = code.indexOf(expression);

      assert.ok(member);
      assert.equal(member.declKind, "variable");
      assert.equal(member.parent, owner.symbol);
      assert.equal(member.span_start, start);
      assert.equal(member.span_end, start + expression.length);
      assert.equal(code.slice(member.span_start, member.span_end), expression);

      assert.equal(
        facts.some((fact) => fact.role === "ref" && fact.name === memberName),
        false,
        `declaration ${memberName} does not emit a reference`,
      );
    }
  });
}

it("preserves initializer references and calls under their enum members", () => {
  const code = `enum Computed {
  First = external,
  Second = First + create(),
}`;

  const facts = extractFacts(code, "computed.ts").facts;

  for (const [memberName, role, name] of [
    ["First", "ref", "external"],
    ["Second", "ref", "First"],
    ["Second", "call", "create"],
  ] as const) {
    const member = facts.find(
      (fact) => fact.role === "decl" && fact.name === memberName,
    );

    assert.ok(member, memberName);

    const values = facts.filter(
      (fact) => fact.role === role && fact.name === name,
    );

    assert.equal(
      values.length,
      1,
      `${role} ${name}`,
    );

    assert.equal(values[0]?.parent, member.symbol);
  }

  assert.equal(
    facts.some((fact) => fact.role === "ref" && fact.name === "Second"),
    false,
  );
});

it("keeps same-name members in different enums distinct", () => {
  const code = "enum First { Ready }\nenum Second { Ready = 1 }";
  const facts = extractFacts(code, "distinct.ts").facts;

  const members = facts.filter(
    (fact) => fact.role === "decl" && fact.name === "Ready",
  );

  assert.equal(members.length, 2);
  assert.equal(new Set(members.map((member) => member.symbol)).size, 2);
  assert.equal(new Set(members.map((member) => member.parent)).size, 2);

  assert.deepEqual(
    members.map(
      (member) => facts.find((fact) => fact.symbol === member.parent)?.name,
    ),
    ["First", "Second"],
  );
});
