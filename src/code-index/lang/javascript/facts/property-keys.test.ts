/** Независимые семантики ключей, значений и bindings через публичный extractor. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../../fact-graph/model/types.ts";
import { extractFacts } from "./extract.ts";

function propertyKeys(facts: Fact[]): Fact[] {
  return facts.filter((fact) => fact.referenceKind === "property-key");
}

function assertExactNames(code: string, facts: Fact[]): void {
  for (const fact of facts) {
    assert.equal(typeof fact.name_start, "number");
    assert.equal(typeof fact.name_end, "number");
    assert.equal(code.slice(fact.name_start, fact.name_end), fact.name);
  }
}

for (const extension of ["js", "ts"]) {
  it(`extracts static object keys independently from their values (${extension})`, () => {
    const code = String.raw`const handler = callback;
consume({ handler: callback, handler, nested: { work: callback },
  method() {}, "quoted": callback, ["computed"]: callback,
  12: callback, [13]: callback, "es\u0063aped": callback, "": callback,
  [dynamic]: callback, ...spread });`;

    const facts = extractFacts(code, `objects.${extension}`).facts;
    const keys = propertyKeys(facts);

    assert.deepEqual(
      keys.map((fact) => fact.name),
      [
        "handler",
        "handler",
        "nested",
        "work",
        "method",
        "quoted",
        "computed",
        "12",
        "13",
        String.raw`es\u0063aped`,
        '""',
      ],
    );

    assertExactNames(code, keys);

    assert.ok(keys.every((fact) => fact.role === "ref" && fact.access == null));

    const shorthandStart = code.indexOf("handler, nested");

    const shorthand = facts.filter(
      (fact) => fact.role === "ref" && fact.name_start === shorthandStart,
    );

    assert.deepEqual(
      shorthand.map((fact) => fact.referenceKind),
      [undefined, "property-key"],
    );

    assert.equal(shorthand[0]?.access, "read");

    for (const name of ["dynamic", "spread"]) {
      const refs = facts.filter(
        (fact) => fact.role === "ref" && fact.name === name,
      );

      assert.equal(refs.length, 1);
      assert.equal(refs[0]?.referenceKind, undefined);
    }
  });

  it(`keeps destructuring keys, renamed bindings and defaults separate (${extension})`, () => {
    const annotation = extension === "ts" ? ": Options" : "";

    const code = `function consume({ handler, renamed: local = fallback,
  nested: { work }, short = fallback, [dynamic]: computed, ...rest }${annotation}) {
  local();
}
const { handler: other = fallback, nested: { work: nestedWork },
  short = fallback, [dynamic]: dynamicBinding, ...remaining } = source;`;

    const facts = extractFacts(code, `bindings.${extension}`).facts;
    const keys = propertyKeys(facts);

    assert.deepEqual(
      keys.map((fact) => fact.name),
      [
        "handler",
        "renamed",
        "nested",
        "work",
        "short",
        "handler",
        "nested",
        "work",
        "short",
      ],
    );

    assertExactNames(code, keys);

    for (const name of [
      "handler",
      "local",
      "work",
      "short",
      "computed",
      "rest",
      "other",
      "nestedWork",
      "dynamicBinding",
      "remaining",
    ]) {
      assert.ok(
        facts.some((fact) => fact.role === "decl" && fact.name === name),
        name,
      );
    }

    assert.equal(
      facts.filter((fact) => fact.role === "ref" && fact.name === "fallback")
        .length,
      4,
    );

    assert.equal(
      facts.filter((fact) => fact.role === "ref" && fact.name === "dynamic")
        .length,
      2,
    );

    assert.equal(
      facts.some((fact) => fact.role === "ref" && fact.name === "local"),
      false,
    );

    assert.ok(
      facts.some((fact) => fact.role === "call" && fact.name === "local"),
    );
  });

  it(`extracts destructuring assignment keys without creating bindings (${extension})`, () => {
    const code = "({ handler, named: local = fallback, ...rest } = source);";
    const facts = extractFacts(code, `assignment.${extension}`).facts;

    assert.deepEqual(
      propertyKeys(facts).map((fact) => fact.name),
      ["handler", "named"],
    );

    assert.equal(
      facts.some((fact) => fact.role === "decl"),
      false,
    );

    for (const name of ["handler", "local", "fallback", "rest", "source"]) {
      assert.ok(
        facts.some(
          (fact) =>
            fact.role === "ref" &&
            fact.name === name &&
            fact.referenceKind == null,
        ),
        name,
      );
    }
  });
}

for (const extension of ["jsx", "tsx"]) {
  it(`records exact JSX keys and values at different positions (${extension})`, () => {
    const code =
      '<Component handler={handler} flag data-name="text" ns:name={callback} {...spread} />';

    const facts = extractFacts(code, `component.${extension}`).facts;
    const keys = propertyKeys(facts);

    assert.deepEqual(
      keys.map((fact) => fact.name),
      ["handler", "flag", "data-name", "ns:name"],
    );

    assertExactNames(code, keys);

    const handlers = facts.filter(
      (fact) => fact.role === "ref" && fact.name === "handler",
    );

    assert.equal(handlers.length, 2);
    assert.equal(handlers[0]?.name_start, code.indexOf("handler="));
    assert.equal(handlers[0]?.referenceKind, "property-key");
    assert.equal(handlers[1]?.name_start, code.indexOf("{handler}") + 1);
    assert.equal(handlers[1]?.referenceKind, undefined);
    assert.equal(handlers[1]?.jsxAttr, "handler");

    const callback = facts.find(
      (fact) => fact.role === "ref" && fact.name === "callback",
    );

    assert.ok(callback);
    assert.equal(callback.jsxAttr, "ns:name");
    assertExactNames(code, [callback]);

    assert.equal(
      facts.some((fact) => fact.name === "ns" || fact.name === "name"),
      false,
    );

    assert.ok(
      facts.some((fact) => fact.role === "ref" && fact.name === "spread"),
    );
  });
}
