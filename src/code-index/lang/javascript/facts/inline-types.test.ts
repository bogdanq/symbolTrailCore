/** Анонимные объектные типы получают адресуемые объявления без подмены runtime-объектов. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../../fact-graph/model/types.ts";
import { extractFacts } from "./extract.ts";

const BODY = "{ handler: () => void }";

for (const [name, code, owner] of [
  [
    "parameter",
    `const unicode = "😀"; function consume(props: ${BODY}) {}`,
    "consume",
  ],
  [
    "destructured parameter",
    `function consume({ handler }: ${BODY}) {}`,
    "consume",
  ],
  ["variable annotation", `const value: ${BODY} = source;`, undefined],
  [
    "return annotation",
    `function create(): ${BODY} { return source; }`,
    "create",
  ],
  ["generic argument", `const value: Box<${BODY}> = source;`, undefined],
  [
    "type constraint",
    `function consume<T extends ${BODY}>(props: T) {}`,
    "consume",
  ],
  ["union member", `type Choice = string | ${BODY};`, "Choice"],
] as const) {
  it(`extracts exact inline type and property declarations in ${name}`, () => {
    const facts = extractFacts(code, "inline.ts").facts;
    const start = code.indexOf(BODY);

    const containers = facts.filter(
      (fact) =>
        fact.role === "decl" &&
        fact.declKind === "type" &&
        fact.span_start === start &&
        fact.span_end === start + BODY.length,
    );

    assert.equal(containers.length, 1);

    const container = containers[0];

    assert.ok(container);

    const member = facts.find(
      (fact) =>
        fact.role === "decl" &&
        fact.declKind === "variable" &&
        fact.name === "handler",
    );

    assert.ok(member);
    assert.equal(member.parent, container.symbol);
    assert.equal(member.declKind, "variable");
    assert.equal(code.slice(container.span_start, container.span_end), BODY);
    assert.equal(container.signature, BODY);

    if (owner) {
      const parent = facts.find(
        (fact) => fact.role === "decl" && fact.name === owner,
      );

      assert.ok(parent);
      assert.equal(container.parent, parent.symbol);
    }

    assert.ok(facts.every((fact) => fact.origin == null));
  });
}

it("keeps same-name inline members and their containers distinct on one line", () => {
  const code = `function consume(a: ${BODY}, b: ${BODY}) {}`;
  const facts = extractFacts(code, "repeated.ts").facts;

  const containers = facts.filter(
    (fact) => fact.role === "decl" && fact.declKind === "type",
  );

  const members = facts.filter(
    (fact) => fact.role === "decl" && fact.name === "handler",
  );

  assert.equal(containers.length, 2);
  assert.equal(members.length, 2);
  assert.equal(new Set(containers.map((fact) => fact.symbol)).size, 2);
  assert.equal(new Set(members.map((fact) => fact.symbol)).size, 2);

  for (const member of members) {
    const parent = containers.find((fact) => fact.symbol === member.parent);

    assert.ok(parent);
    assert.ok(member.span_start != null && parent.span_start != null);
    assert.ok(member.span_end != null && parent.span_end != null);
    assert.ok(member.span_start > parent.span_start);
    assert.ok(member.span_end < parent.span_end);
  }

  assert.deepEqual(
    facts.map((fact) => fact.symbol),
    extractFacts(code, "repeated.ts").facts.map((fact) => fact.symbol),
  );
});

it("keeps nested inline properties and method signatures under their exact owners", () => {
  const code =
    "function consume(props: { actions: { run(): void }; other: { run(): void } }) {}";

  const facts = extractFacts(code, "nested.ts").facts;

  const methods = facts.filter(
    (fact) => fact.role === "decl" && fact.name === "run",
  );

  assert.equal(methods.length, 2);
  assert.equal(new Set(methods.map((fact) => fact.symbol)).size, 2);

  assert.deepEqual(
    methods.map((method) => {
      assert.equal(method.declKind, "method");

      return facts.find((fact) => fact.symbol === method.parent)?.name;
    }),
    ["actions", "other"],
  );
});

it("preserves named type member addresses and ignores runtime object bodies", () => {
  const code = [
    "type anonymous = { handler: () => void; nested: { run(): void } };",
    "interface Named { handler: () => void }",
    `const value: ${BODY} = source;`,
    "const runtime = { handler: callback };",
    "function create() { return { handler: callback }; }",
  ].join("\n");

  const facts = extractFacts(code, "named.ts").facts;

  const namedSymbols = [
    "named.ts///anonymous/type",
    "named.ts/anonymous//handler/variable",
    "named.ts/anonymous//nested/variable",
    "named.ts/anonymous.nested//run/method",
    "named.ts///Named/type",
    "named.ts/Named//handler/variable",
  ];

  for (const symbol of namedSymbols)
    assert.ok(
      facts.some((fact) => fact.symbol === symbol),
      symbol,
    );

  const types: Fact[] = facts.filter(
    (fact) => fact.role === "decl" && fact.declKind === "type",
  );

  assert.equal(types.length, 3);
});
