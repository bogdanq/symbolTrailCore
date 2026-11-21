import { it } from "node:test";
import assert from "node:assert/strict";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`declares constructor fields once per owning class and names assigned arrows (${extension})`, () => {
    const file = `constructors.${extension}`;

    const code = `export class Box {
  value = 12;
  constructor() { this.value = 15; }
}
export class Box2 {
  constructor() {
    this.value = 13;
    this.value = 16;
    this.foo = () => this.value;
    const value = 99;
    const local = () => value;
    this.foo();
    local();
  }
}
export class Box3 {
  constructor() {
    this.value = 14;
    this.foo = (() => this.value);
  }
}
new Box2().foo();
new Box3().foo();
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      const declarations = facts.filter((fact) => fact.role === "decl");

      const fields = declarations.filter(
        (fact) => fact.name === "value" && fact.parent?.endsWith("/class"),
      );

      assert.equal(fields.length, 3);
      assert.equal(new Set(fields.map((fact) => fact.symbol)).size, 3);

      const byClass = new Map(fields.map((fact) => [fact.inClass, fact]));

      for (const name of ["Box", "Box2", "Box3"]) {
        const owner = declarations.find(
          (fact) => fact.name === name && fact.declKind === "class",
        );

        assert.ok(owner);
        assert.equal(byClass.get(name)?.parent, owner.symbol);
      }

      const arrows = declarations.filter(
        (fact) => fact.name === "foo" && fact.declKind === "function",
      );

      assert.equal(arrows.length, 2);
      assert.notEqual(arrows[0]!.symbol, arrows[1]!.symbol);

      for (const reference of facts.filter(
        (fact) =>
          fact.role === "ref" &&
          fact.object === "this" &&
          fact.name === "value",
      )) {
        assert.deepEqual(reference.origin, {
          file,
          symbol: byClass.get(reference.inClass)!.symbol,
        });
      }

      const call = facts.find(
        (fact) =>
          fact.role === "call" && fact.object === "this" && fact.name === "foo",
      );

      const arrow = arrows.find((fact) => fact.inClass === "Box2");

      assert.ok(arrow);
      assert.deepEqual(call?.origin, { file, symbol: arrow.symbol });

      if (extension === "js") {
        const external = facts.filter(
          (fact) =>
            fact.role === "call" &&
            fact.name === "foo" &&
            fact.object !== "this",
        );

        assert.equal(external.length, 2);

        for (const call of external) {
          const target = arrows.find((fact) => fact.inClass === call.object);

          assert.ok(target);
          assert.deepEqual(call.origin, { file, symbol: target.symbol });
        }
      }

      const local = declarations.find(
        (fact) => fact.name === "value" && fact.inFunction === "constructor",
      );

      const localRead = facts.find(
        (fact) => fact.role === "ref" && fact.name === "value" && !fact.object,
      );

      assert.ok(local);
      assert.deepEqual(localRead?.origin, { file, symbol: local.symbol });

      for (const arrow of arrows) {
        const reference = facts.find(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "value" &&
            fact.parent === arrow.symbol,
        );

        assert.ok(reference);
      }
    });
  });

  it(`separates fields of same-name classes and reuses declarations after the constructor (${extension})`, () => {
    const file = `owners.${extension}`;

    const code = `export function create() {
  {
    class Box {
      constructor() { this.value = 1; this.foo = () => this.value; }
    }
    new Box();
  }
  {
    class Box {
      constructor() { this.value = 2; this.foo = () => this.value; }
    }
    new Box();
  }
}
export class Explicit {
  constructor() { this.value = 3; }
  value = 4;
}
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      const declarations = new Map(
        facts
          .filter((fact) => fact.role === "decl")
          .map((fact) => [fact.symbol, fact]),
      );

      const fields = [...declarations.values()].filter(
        (fact) => fact.name === "value",
      );

      assert.equal(fields.length, 3);
      assert.equal(new Set(fields.map((fact) => fact.parent)).size, 3);

      for (const reference of facts.filter(
        (fact) =>
          fact.role === "ref" &&
          fact.object === "this" &&
          fact.name === "value",
      )) {
        const field = declarations.get(reference.origin?.symbol ?? "");
        let owner = declarations.get(reference.parent ?? "");

        while (owner && owner.declKind !== "class") {
          owner = declarations.get(owner.parent ?? "");
        }

        assert.ok(field);
        assert.ok(owner);
        assert.equal(field.parent, owner.symbol);
      }
    });
  });

  it(`does not turn writes on another receiver or dynamic this into class fields (${extension})`, () => {
    const file = `receivers.${extension}`;

    const code = `export class Box {
  constructor() {
    const other = {};
    other.value = 1;
    function differentThis() { this.value = 2; }
    const callback = function () { this.value = 3; };
    this.foo = () => foo();
    differentThis();
    callback();
  }
}
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      assert.equal(
        facts.some((fact) => fact.role === "decl" && fact.name === "value"),
        false,
      );

      const call = facts.find(
        (fact) => fact.role === "call" && fact.name === "foo" && !fact.object,
      );

      assert.ok(call);
      assert.equal(call.origin, undefined);
    });
  });

  it(`keeps a static constructor method separate from instance initialization (${extension})`, () => {
    const file = `static.${extension}`;

    const code = `export class Box {
  constructor() { this.value = 1; this.foo = () => this.value; }
  static constructor() { this.value = 2; return this.value; }
}`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      assert.equal(
        facts.filter((fact) => fact.role === "decl" && fact.name === "value")
          .length,
        1,
      );

      const references = facts.filter(
        (fact) =>
          fact.role === "ref" && fact.name === "value" && fact.line === 3,
      );

      assert.equal(references.length, 2);

      for (const reference of references)
        assert.equal(reference.origin, undefined);
    });
  });

  it(`resolves class fields, arrow functions and same-name bindings (${extension})`, () => {
    const file = `box.${extension}`;

    const code = `export class Box {
  value = 12;
  static value = 24;
  foo = () => this.value;
  read() { return this.value; }
  write() { this.value = 13; }
}
const box = new Box();
box.foo();
box.read();
box.value;
box.value = 14;
Box.value;
export function local() {
  let value = 36;
  return () => value;
}
export class Other {
  value = 48;
  foo = () => this.value;
}
const other = new Other();
other.value;
export class Child extends Box {
  inherited = () => this.value;
}
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      const declarations = facts.filter((fact) => fact.role === "decl");

      const valueAt = (line: number) => {
        const declaration = declarations.find(
          (fact) => fact.name === "value" && fact.line === line,
        );

        assert.ok(declaration, `value at ${line}`);

        return declaration;
      };

      const instance = valueAt(2);
      const staticField = valueAt(3);
      const local = valueAt(15);
      const other = valueAt(19);

      const targets = new Map([
        [4, instance],
        [5, instance],
        [6, instance],
        [11, instance],
        [12, instance],
        [13, staticField],
        [16, local],
        [20, other],
        [23, other],
        [25, instance],
      ]);

      const references = facts.filter(
        (fact) => fact.role === "ref" && fact.name === "value",
      );

      assert.equal(references.length, targets.size);

      for (const reference of references) {
        const declaration = targets.get(reference.line);

        assert.ok(declaration, `reference at ${reference.line}`);

        assert.deepEqual(reference.origin, {
          file,
          symbol: declaration.symbol,
        });

        assert.equal(reference.originResolution?.target, "binding");

        assert.equal(
          reference.access,
          reference.line === 6 || reference.line === 12 ? "write" : "read",
        );
      }

      const arrow = declarations.filter(
        (fact) => fact.name === "foo" && fact.inClass === "Box",
      );

      assert.equal(arrow.length, 1);
      assert.equal(arrow[0]!.declKind, "function");

      const owner = declarations.find(
        (fact) => fact.declKind === "class" && fact.name === "Box",
      );

      assert.ok(owner);
      assert.equal(instance.parent, owner.symbol);
      assert.equal(arrow[0]!.parent, owner.symbol);

      assert.equal(
        references.find((fact) => fact.line === 4)?.parent,
        arrow[0]!.symbol,
      );

      const call = facts.find(
        (fact) => fact.role === "call" && fact.name === "foo",
      );

      assert.deepEqual(call?.origin, { file, symbol: arrow[0]!.symbol });
      assert.equal(call?.originResolution?.target, "declaration");

      const method = declarations.find(
        (fact) => fact.declKind === "method" && fact.name === "read",
      );

      const methodCall = facts.find(
        (fact) => fact.role === "call" && fact.name === "read",
      );

      assert.ok(method);
      assert.deepEqual(methodCall?.origin, { file, symbol: method.symbol });
    });
  });

  it(`keeps reads of member receivers and keys while recording writes (${extension})`, () => {
    const file = `writes.${extension}`;

    const code = `export function update(obj, key) {
  obj.value = 12;
  obj.value++;
  obj.value += 1;
  obj.nested.value = 24;
  obj[key.value] = 36;
  return obj.value;
}`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap, { deferTypes: true })[file]!.facts;

      const references = facts.filter(
        (fact) => fact.role === "ref" && fact.name === "value",
      );

      assert.deepEqual(
        references.map((fact) => [fact.line, fact.access]),
        [
          [2, "write"],
          [3, "write"],
          [4, "write"],
          [5, "write"],
          [6, "read"],
          [7, "read"],
        ],
      );

      assert.ok(
        facts.some(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "nested" &&
            fact.access === "read",
        ),
      );
    });
  });
}

it("reuses TypeScript parameter properties without hiding plain parameter assignments", () => {
  const file = "parameters.ts";

  const code = `export class Box {
  constructor(public value: number, readonly other = 1, input = 2) {
    this.value = 3;
    this.other = 4;
    this.input = input;
    this.foo = () => this.input;
  }
}`;

  withFixture({ [file]: code }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

    const facts = buildFactsMap(fileMap)[file]!.facts;

    for (const name of ["value", "other"]) {
      const declarations = facts.filter(
        (fact) => fact.role === "decl" && fact.name === name,
      );

      assert.equal(declarations.length, 1);
      assert.equal(declarations[0]!.declKind, "parameter");

      const reference = facts.find(
        (fact) =>
          fact.role === "ref" && fact.name === name && fact.object === "this",
      );

      assert.deepEqual(reference?.origin, {
        file,
        symbol: declarations[0]!.symbol,
      });
    }

    assert.equal(
      facts.filter((fact) => fact.role === "decl" && fact.name === "input")
        .length,
      2,
    );
  });
});
