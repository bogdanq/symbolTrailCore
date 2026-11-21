import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "./extract.ts";

for (const extension of ["js", "ts"]) {
  it(`extracts literal subscript calls with exact ranges (${extension})`, () => {
    const cases = [
      { expression: "obj['save'](value)", object: "obj", name: "save" },
      { expression: 'obj["save"]()', object: "obj", name: "save" },
      { expression: "obj[`save`]()", object: "obj", name: "save" },
      { expression: "obj?.['save']?.(value)", object: "obj", name: "save" },
      { expression: "obj[\n  'save'\n]()", object: "obj", name: "save" },
      {
        expression: "obj['api']['save']()",
        object: "obj['api']",
        name: "save",
      },
      { expression: "obj['api'].save()", object: "obj['api']", name: "save" },
      { expression: "obj[key]['save']()", object: "obj[key]", name: "save" },
      {
        expression: "(flag ? first : second)['save']()",
        object: "flag ? first : second",
        name: "save",
      },
      { expression: "factory()['save']()", object: "factory", name: "save" },
      { expression: "obj['save-key']()", object: "obj", name: "save-key" },
      {
        expression: "new registry['Store']()",
        object: "registry",
        name: "Store",
      },
    ];

    for (const { expression, object, name } of cases) {
      const source = `const text = "😀";\n${expression};`;
      const facts = extractFacts(source, `entry.${extension}`).facts;

      const calls = facts.filter(
        (fact) => fact.role === "call" && fact.name === name,
      );

      assert.equal(
        calls.length,
        1,
        expression,
      );

      const call = calls[0]!;
      const start = source.indexOf(expression);
      const nameStart = source.lastIndexOf(name);

      assert.equal(
        call.object,
        object,
        expression,
      );

      assert.equal(
        call.name_start,
        nameStart,
        expression,
      );

      assert.equal(
        call.name_end,
        nameStart + name.length,
        expression,
      );

      assert.equal(
        call.call_start,
        start,
        expression,
      );

      assert.equal(
        call.call_end,
        start + expression.length,
        expression,
      );

      assert.equal(call.isNew, expression.startsWith("new ") || undefined);

      assert.equal(
        facts.some((fact) => fact.role === "ref" && fact.name === name),
        false,
      );
    }
  });

  it(`does not infer computed keys or lose their nested calls (${extension})`, () => {
    const cases = [
      { expression: "obj[key](nested())", calls: ["nested"] },
      { expression: "obj['sa' + 've'](nested())", calls: ["nested"] },
      { expression: "obj[getKey()](nested())", calls: ["getKey", "nested"] },
      { expression: "obj[`sa${part}`](nested())", calls: ["nested"] },
    ];

    for (const { expression, calls } of cases) {
      const facts = extractFacts(expression, `entry.${extension}`).facts;

      assert.deepEqual(
        facts.filter((fact) => fact.role === "call").map((fact) => fact.name),
        calls,
        expression,
      );

      assert.ok(
        facts.some((fact) => fact.role === "ref" && fact.name === "obj"),
      );
    }
  });
}
