/** Владельцы объявлений не подменяют исполняющую область инициализаторов. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../../fact-graph/model/types.ts";
import { extractFacts } from "./extract.ts";

function declaration(facts: Fact[], name: string, parent?: Fact): Fact {
  const found = facts.filter(
    (fact) =>
      fact.role === "decl" &&
      fact.name === name &&
      (parent == null || fact.parent === parent.symbol),
  );

  assert.equal(
    found.length,
    1,
    `${parent?.name ?? "file"}.${name}`,
  );

  return found[0]!;
}

for (const extension of ["js", "ts"]) {
  it(`keeps returned property inputs in the factory scope (${extension})`, () => {
    const code = `function work() { return 1; }
export function make() {
  const local = { eager: work(), nested: { value: 1 } };
  return {
    run: work,
    local,
    nested: { value: 2 },
    method() { return work(); },
    arrow: () => work(),
  };
}`;

    const facts = extractFacts(code, `objects.${extension}`).facts;
    const make = declaration(facts, "make");

    const local = declaration(
      facts,
      "local",
      make,
    );

    const eager = declaration(
      facts,
      "eager",
      local,
    );

    const returned = declaration(
      facts,
      "anonymous",
      make,
    );

    const run = declaration(
      facts,
      "run",
      returned,
    );

    const method = declaration(
      facts,
      "method",
      returned,
    );

    const arrow = declaration(
      facts,
      "arrow",
      returned,
    );

    const nested = declaration(
      facts,
      "nested",
      returned,
    );

    const value = declaration(
      facts,
      "value",
      nested,
    );

    assert.equal(returned.declKind, "object");
    assert.equal(eager.declKind, "variable");
    assert.equal(run.declKind, "variable");
    assert.equal(code.slice(run.span_start, run.span_end), "run: work");
    assert.equal(code.slice(value.span_start, value.span_end), "value: 2");

    const input = facts.find(
      (fact) => fact.role === "ref" && fact.name === "work",
    );

    assert.ok(input);
    assert.equal(input.parent, make.symbol);
    assert.equal(code.slice(input.name_start, input.name_end), "work");

    const calls = facts.filter(
      (fact) => fact.role === "call" && fact.name === "work",
    );

    assert.deepEqual(
      calls.map((fact) => fact.parent),
      [make.symbol, method.symbol, arrow.symbol],
    );

    const shorthand = facts.find(
      (fact) => fact.role === "ref" && fact.name === "local",
    );

    assert.ok(shorthand);
    assert.equal(shorthand.parent, make.symbol);
  });

  it(`keeps implicit field initialization in its method scope (${extension})`, () => {
    const code = `function work() { return 1; }
export class Box {
  field = { nested: { value: 1 } };
  static field = { nested: { value: 2 } };
  constructor() {
    this.created = work();
    this.options = { nested: { value: 3 } };
    this.callback = () => this.created;
  }
  initialize() {
    const set = () => { this.fromArrow = work(); };
    function detached() { this.fromDynamic = work(); }
    const holder = { method() { this.fromObject = work(); } };
    set();
  }
  static initialize() { this.fromStatic = work(); }
}`;

    const facts = extractFacts(code, `fields.${extension}`).facts;
    const box = declaration(facts, "Box");

    const constructor = declaration(
      facts,
      "constructor",
      box,
    );

    const created = declaration(
      facts,
      "created",
      box,
    );

    const options = declaration(
      facts,
      "options",
      box,
    );

    const nested = declaration(
      facts,
      "nested",
      options,
    );

    const callback = declaration(
      facts,
      "callback",
      box,
    );

    const initialize = facts.find(
      (fact) =>
        fact.role === "decl" &&
        fact.name === "initialize" &&
        fact.object === "this",
    );

    assert.ok(initialize);
    assert.equal(created.object, "this");

    assert.equal(
      code.slice(created.span_start, created.span_end),
      "this.created = work()",
    );

    assert.equal(
      declaration(
        facts,
        "value",
        nested,
      ).parent,
      nested.symbol,
    );

    assert.equal(callback.declKind, "function");
    assert.equal(callback.object, "this");
    assert.ok(callback.signature?.endsWith("=>"));

    assert.equal(
      declaration(
        facts,
        "fromArrow",
        box,
      ).object,
      "this",
    );

    for (const name of ["fromDynamic", "fromObject", "fromStatic"]) {
      assert.equal(
        facts.some((fact) => fact.role === "decl" && fact.name === name),
        false,
        name,
      );
    }

    const fields = facts.filter(
      (fact) => fact.role === "decl" && fact.name === "field",
    );

    assert.equal(fields.length, 2);
    assert.ok(fields.every((fact) => fact.parent === box.symbol));
    assert.equal(fields.filter((fact) => fact.object === "this").length, 1);

    const creation = facts.find(
      (fact) => fact.role === "call" && fact.line === 6,
    );

    assert.ok(creation);
    assert.equal(creation.parent, constructor.symbol);

    const read = facts.find(
      (fact) => fact.role === "ref" && fact.name === "created",
    );

    assert.ok(read);
    assert.equal(read.parent, callback.symbol);
    assert.equal(read.object, "this");

    assert.ok(
      facts.every((fact) => !("memberOf" in fact) && !("selfName" in fact)),
    );
  });

  it(`keeps colliding owners and lexical parents exact (${extension})`, () => {
    const code = `export function make() {
  const left = { run: () => work(), nested: { value: 1 } };
  const right = { run: () => work(), nested: { value: 2 } };
  return { left, right };
}`;

    const facts = extractFacts(code, `collisions.${extension}`).facts;
    const make = declaration(facts, "make");

    const left = declaration(
      facts,
      "left",
      make,
    );

    const right = declaration(
      facts,
      "right",
      make,
    );

    const leftRun = declaration(
      facts,
      "run",
      left,
    );

    const rightRun = declaration(
      facts,
      "run",
      right,
    );

    const returned = declaration(
      facts,
      "anonymous",
      make,
    );

    assert.notEqual(leftRun.symbol, rightRun.symbol);

    const calls = facts.filter((fact) => fact.role === "call");

    assert.deepEqual(
      calls.map((fact) => fact.parent),
      [leftRun.symbol, rightRun.symbol],
    );

    for (const owner of [left, right]) {
      const nested = declaration(
        facts,
        "nested",
        owner,
      );

      const value = declaration(
        facts,
        "value",
        nested,
      );

      assert.equal(value.parent, nested.symbol);

      declaration(
        facts,
        owner.name,
        returned,
      );
    }

    assert.ok(
      facts
        .filter((fact) => fact.role === "ref")
        .every((fact) => fact.parent === make.symbol),
    );
  });
}
