/**
 * DECL.parent задаёт владельца поля; parent ссылок сохраняет исполняющую область.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import type { Fact } from "../../model/types.ts";

for (const extension of ["js", "ts"]) {
  it(`declares fields first assigned in instance methods and preserves lexical captures (${extension})`, () => {
    const file = `methods.${extension}`;

    const code = `export class Box {
  value = 12;
  constructor() { this.value = 13; }
  initialize() {
    this.value = 14;
    this.value2 = this.value;
    this.value2 = 15;
    const value = 99;
    this.foo = () => value + this.value2;
  }
  read() { return this.value2; }
}
export class Other {
  initialize() { this.value2 = 24; }
  read() { return this.value2; }
}
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      const declarations = facts.filter((fact) => fact.role === "decl");

      const owners = declarations.filter((fact) => fact.declKind === "class");

      const fields = declarations.filter((fact) => fact.name === "value2");

      assert.equal(fields.length, 2);
      assert.notEqual(fields[0]!.symbol, fields[1]!.symbol);

      for (const owner of owners) {
        const field = fields.find((fact) => fact.parent === owner.symbol);

        assert.ok(field);
        assert.equal(field.parent, owner.symbol);

        const uses = facts.filter(
          (fact) =>
            fact.role === "ref" &&
            fact.object === "this" &&
            fact.name === "value2" &&
            fact.inClass === owner.name,
        );

        assert.deepEqual(
          uses.map((fact) => fact.access).sort(),
          owner.name === "Box" ? ["read", "read", "write"] : ["read"],
        );

        for (const use of uses) {
          assert.deepEqual(use.origin, { file, symbol: field.symbol });
        }
      }

      assert.equal(
        declarations.filter(
          (fact) =>
            fact.name === "value" &&
            owners.some((owner) => fact.parent === owner.symbol),
        ).length,
        1,
      );

      const local = declarations.find(
        (fact) => fact.name === "value" && fact.inFunction === "initialize",
      );

      const arrow = declarations.find((fact) => fact.name === "foo");

      assert.ok(local);
      assert.ok(arrow);

      const method = declarations.find(
        (fact) => fact.name === "initialize" && fact.inClass === "Box",
      );

      const owner = owners.find((fact) => fact.name === "Box");

      assert.ok(method);
      assert.ok(owner);
      assert.equal(local.parent, method.symbol);
      assert.equal(arrow.parent, owner.symbol);

      const captured = facts.find(
        (fact) =>
          fact.role === "ref" &&
          fact.name === "value" &&
          !fact.object &&
          fact.parent === arrow.symbol,
      );

      assert.deepEqual(captured?.origin, { file, symbol: local.symbol });
    });
  });

  it(`collects lexical arrow writes without taking dynamic or static this as the instance (${extension})`, () => {
    const file = `receivers.${extension}`;

    const code = `export class Box {
  initialize() {
    const assign = () => { this.value = 12; };
    function detached() { this.dynamic = 24; }
    const callback = function () { this.dynamic = 36; };
    assign();
    detached();
    callback();
  }
  static initialize() { this.staticValue = 48; }
  read() { return this.value; }
}
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      const declarations = facts.filter((fact) => fact.role === "decl");

      const owner = declarations.find((fact) => fact.declKind === "class");

      const value = declarations.find((fact) => fact.name === "value");

      assert.ok(owner);
      assert.ok(value);
      assert.equal(value.parent, owner.symbol);

      assert.equal(
        declarations.some(
          (fact) => fact.name === "dynamic" || fact.name === "staticValue",
        ),
        false,
      );

      const read = facts.find(
        (fact) => fact.role === "ref" && fact.name === "value",
      );

      assert.deepEqual(read?.origin, { file, symbol: value.symbol });
    });
  });

  it(`owns nested object members by exact declarations and resolves property uses (${extension})`, () => {
    const file = `objects.${extension}`;

    const code = `export class Box {
  value = 12;
  param = { id: 12, fff: () => this.value, nested: { id: 24 } };
  other = { id: 36, fff: () => 48 };
  read() {
    this.param.fff();
    this.other.fff();
    return this.param.id + this.other.id + this.param.nested.id;
  }
}
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      const declarations = facts.filter((fact) => fact.role === "decl");

      const owner = declarations.find((fact) => fact.declKind === "class");

      assert.ok(owner);

      const param = declarations.find((fact) => fact.name === "param");

      const other = declarations.find((fact) => fact.name === "other");

      assert.ok(param);
      assert.ok(other);
      assert.equal(param.parent, owner.symbol);
      assert.equal(other.parent, owner.symbol);

      const nested = declarations.find(
        (fact) => fact.name === "nested" && fact.parent === param.symbol,
      );

      assert.ok(nested);

      const members = [
        { receiver: "this.param", owner: param, name: "id", kind: "variable" },
        { receiver: "this.other", owner: other, name: "id", kind: "variable" },
        {
          receiver: "this.param.nested",
          owner: nested,
          name: "id",
          kind: "variable",
        },
        { receiver: "this.param", owner: param, name: "fff", kind: "function" },
        { receiver: "this.other", owner: other, name: "fff", kind: "function" },
      ];

      const targets = new Set<string>();

      for (const member of members) {
        const declaration = declarations.find(
          (fact) =>
            fact.name === member.name && fact.parent === member.owner.symbol,
        );

        assert.ok(declaration);
        assert.equal(declaration.parent, member.owner.symbol);
        assert.equal(declaration.declKind, member.kind);
        targets.add(declaration.symbol);

        const use = facts.find(
          (fact) =>
            (fact.role === "ref" || fact.role === "call") &&
            fact.name === member.name &&
            fact.object === member.receiver,
        );

        assert.ok(use);
        assert.deepEqual(use.origin, { file, symbol: declaration.symbol });
      }

      assert.equal(targets.size, members.length);

      const value = declarations.find(
        (fact) => fact.name === "value" && fact.parent === owner.symbol,
      );

      const valueRead = facts.find(
        (fact) =>
          fact.role === "ref" &&
          fact.name === "value" &&
          fact.object === "this",
      );

      assert.ok(value);
      assert.deepEqual(valueRead?.origin, { file, symbol: value.symbol });
    });
  });

  it(`does not treat class members as bare lexical bindings (${extension})`, () => {
    const externalFile = `external.${extension}`;
    const missingFile = `missing.${extension}`;

    const external = `const param = { id: 99 };
export class Box {
  param = { id: 12 };
  value = param.id;
}
`;

    const missing = `export class Missing {
  param = { id: 12 };
  value = param.id;
}
`;

    withFixture(
      { [externalFile]: external, [missingFile]: missing },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        const factsMap = buildFactsMap(fileMap);
        const facts = factsMap[externalFile]!.facts;

        const lexical = facts.find(
          (fact) =>
            fact.role === "decl" && fact.name === "param" && !fact.inClass,
        );

        const reference = facts.find(
          (fact) =>
            fact.role === "ref" && fact.name === "param" && !fact.object,
        );

        assert.ok(lexical);
        assert.equal(lexical.parent, undefined);

        assert.deepEqual(reference?.origin, {
          file: externalFile,
          symbol: lexical.symbol,
        });

        const unresolved = factsMap[missingFile]!.facts.find(
          (fact) =>
            fact.role === "ref" && fact.name === "param" && !fact.object,
        );

        assert.ok(unresolved);
        assert.equal(unresolved.origin, undefined);
      },
    );
  });

  it(`preserves constructor captures through an object-owned callback (${extension})`, () => {
    const file = `captures.${extension}`;

    const code = `export class Box {
  value = 12;
  constructor() {
    const helper = () => 24;
    const options = { run: () => helper() + this.value };
    this.foo = options.run;
    this.foo();
  }
}
new Box();
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      const declarations = facts.filter((fact) => fact.role === "decl");

      const constructor = declarations.find(
        (fact) => fact.name === "constructor",
      );

      const options = declarations.find((fact) => fact.name === "options");

      const run = declarations.find((fact) => fact.name === "run");

      const helper = declarations.find((fact) => fact.name === "helper");

      const value = declarations.find((fact) => fact.name === "value");

      assert.ok(constructor);
      assert.ok(options);
      assert.ok(run);
      assert.ok(helper);
      assert.ok(value);
      assert.equal(options.parent, constructor.symbol);
      assert.equal(run.parent, options.symbol);

      const helperCall = facts.find(
        (fact) => fact.role === "call" && fact.name === "helper",
      );

      const valueRead = facts.find(
        (fact) =>
          fact.role === "ref" &&
          fact.name === "value" &&
          fact.object === "this",
      );

      assert.equal(helperCall?.parent, run.symbol);
      assert.deepEqual(helperCall?.origin, { file, symbol: helper.symbol });
      assert.equal(valueRead?.parent, run.symbol);
      assert.deepEqual(valueRead?.origin, { file, symbol: value.symbol });
    });
  });

  it(`takes implicit field declarations from the quoted constructor first (${extension})`, () => {
    const file = `constructor.${extension}`;

    const code = `export class Box {
  update() { this.value = 2; }
  ["constructor"]() { this.value = 3; }
  "constructor"() { this.value = 1; }
}`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const field = buildFactsMap(fileMap)[file]?.facts.find(
        (fact) => fact.role === "decl" && fact.name === "value",
      );

      assert.equal(field?.line, 4);
    });
  });

  for (const method of ["constructor", "initialize"]) {
    it(`owns members of an implicit object field assigned in ${method} (${extension})`, () => {
      const file = `assigned-object.${extension}`;

      const code = `export class Box {
  value = 12;
  ${method}() {
    const local = 24;
    this.param = { id: 12, fff: () => local + this.value };
    console.log(this.param.id);
    this.param.fff();
  }
}
`;

      withFixture({ [file]: code }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        const facts = buildFactsMap(fileMap)[file]!.facts;

        const declarations = facts.filter((fact) => fact.role === "decl");

        const owner = declarations.find((fact) => fact.declKind === "class");

        const param = declarations.find((fact) => fact.name === "param");

        const id = declarations.find((fact) => fact.name === "id");

        const arrow = declarations.find((fact) => fact.name === "fff");

        const local = declarations.find((fact) => fact.name === "local");

        const value = declarations.find((fact) => fact.name === "value");

        assert.ok(owner);
        assert.ok(param);
        assert.ok(id);
        assert.ok(arrow);
        assert.ok(local);
        assert.ok(value);
        assert.equal(param.parent, owner.symbol);
        assert.equal(id.parent, param.symbol);
        assert.equal(arrow.parent, param.symbol);

        for (const declaration of [id, arrow]) {
          const use = facts.find(
            (fact) =>
              (fact.role === "ref" || fact.role === "call") &&
              fact.name === declaration.name &&
              fact.object === "this.param",
          );

          assert.ok(use);
          assert.deepEqual(use.origin, { file, symbol: declaration.symbol });
        }

        for (const declaration of [local, value]) {
          const use: Fact | undefined = facts.find(
            (fact) =>
              fact.role === "ref" &&
              fact.name === declaration.name &&
              fact.parent === arrow.symbol,
          );

          assert.ok(use);
          assert.deepEqual(use.origin, { file, symbol: declaration.symbol });
        }
      });
    });
  }

  it(`collects arrow-assigned fields and follows their saved values when supported (${extension})`, () => {
    const file = `wrapped.${extension}`;

    const code = `const param = ({ id: 12 });
export class Box {
  initialize = () => { this.value = param.id; };
  read() { return this.value; }
}
const obj = new Box();
obj.value;
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      const declarations = facts.filter((fact) => fact.role === "decl");

      const owner = declarations.find((fact) => fact.declKind === "class");

      const param = declarations.find((fact) => fact.name === "param");

      const id = declarations.find((fact) => fact.name === "id");

      const value = declarations.find((fact) => fact.name === "value");

      assert.ok(owner);
      assert.ok(param);
      assert.ok(id);
      assert.ok(value);
      assert.equal(id.parent, param.symbol);
      assert.equal(value.parent, owner.symbol);

      const source = facts.find(
        (fact) =>
          fact.role === "ref" &&
          fact.name === "id" &&
          fact.referenceKind == null,
      );

      const key = facts.find(
        (fact) => fact.name === "id" && fact.referenceKind === "property-key",
      );

      const internal = facts.find(
        (fact) =>
          fact.role === "ref" &&
          fact.name === "value" &&
          fact.object === "this",
      );

      const external = facts.find(
        (fact) =>
          fact.role === "ref" && fact.name === "value" && fact.object === "obj",
      );

      assert.ok(source);
      assert.ok(key);
      assert.equal(key.origin, undefined);
      assert.equal(key.lib, undefined);
      assert.ok(internal);
      assert.ok(external);
      assert.deepEqual(source.origin, { file, symbol: id.symbol });

      // JS выводит неявное поле; для TS без объявления остаётся локальный fallback.
      assert.deepEqual(internal.origin, {
        file,
        symbol: extension === "js" ? id.symbol : value.symbol,
      });

      assert.deepEqual(
        external.origin,
        extension === "js" ? { file, symbol: id.symbol } : undefined,
      );
    });
  });

  it(`names wrapped arrows and keeps object method this separate from the containing class (${extension})`, () => {
    const file = `wrapped-arrows.${extension}`;

    const code = `class Base {
  run() { return 1; }
}
export class Box extends Base {
  value = 12;
  foo = (() => this.value);
  param = {
    fff: (() => this.value),
    run() { return this.value; }
  };
}
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const facts = buildFactsMap(fileMap)[file]!.facts;

      const declarations = facts.filter((fact) => fact.role === "decl");

      const owner = declarations.find(
        (fact) => fact.name === "Box" && fact.declKind === "class",
      );

      const value = declarations.find((fact) => fact.name === "value");

      const foo = declarations.find((fact) => fact.name === "foo");

      const param = declarations.find((fact) => fact.name === "param");

      const fff = declarations.find((fact) => fact.name === "fff");

      assert.ok(owner);
      assert.ok(value);
      assert.ok(foo);
      assert.ok(param);
      assert.ok(fff);
      assert.equal(foo.declKind, "function");
      assert.equal(foo.parent, owner.symbol);
      assert.equal(fff.declKind, "function");
      assert.equal(fff.parent, param.symbol);

      for (const arrow of [foo, fff]) {
        const read = facts.find(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "value" &&
            fact.object === "this" &&
            fact.parent === arrow.symbol,
        );

        assert.ok(read);
        assert.deepEqual(read.origin, { file, symbol: value.symbol });
      }

      const run = declarations.find(
        (fact) => fact.name === "run" && fact.parent === param.symbol,
      );

      assert.ok(run);
      assert.equal(run.parent, param.symbol);
      assert.equal(run.overrides, undefined);

      const objectRead = facts.find(
        (fact) =>
          fact.role === "ref" &&
          fact.name === "value" &&
          fact.object === "this" &&
          fact.parent === run.symbol,
      );

      assert.ok(objectRead);
      assert.notEqual(objectRead.origin?.symbol, value.symbol);
    });
  });

  it(`separates property keys from lexical self names of named expressions (${extension})`, () => {
    const file = `self-names.${extension}`;
    const decoyFile = `decoy.${extension}`;

    const code = `import { imported } from "./decoy";
function named() { return 0; }
function same() { return 0; }
class Named {}
export class Box {
  foo = function named() { return named(); };
  imported = function imported() { return imported(); };
  shadow = function named(named) { return named; };
  same = function same() { return same(); };
  control = { same: () => same() };
  param = {
    fff: function named() { return named(); },
    Sub: class Named {
      method() { return Named; }
    }
  };
  invoke() {
    this.foo();
    this.named();
    this.param.fff();
    this.param.named();
    new this.param.Sub();
    new this.param.Named();
  }
}
`;

    withFixture(
      {
        [file]: code,
        [decoyFile]: "export function imported() { return 0; }",
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        const facts = buildFactsMap(fileMap)[file]!.facts;

        const declarations = facts.filter((fact) => fact.role === "decl");

        const owner = declarations.find(
          (fact) => fact.name === "Box" && fact.declKind === "class",
        );

        const param = declarations.find((fact) => fact.name === "param");

        const foo = declarations.find((fact) => fact.name === "foo");

        const fff = declarations.find((fact) => fact.name === "fff");

        const subclass = declarations.find((fact) => fact.name === "Sub");

        assert.ok(owner);
        assert.ok(param);
        assert.ok(foo);
        assert.ok(fff);
        assert.ok(subclass);
        assert.equal(foo.parent, owner.symbol);
        assert.match(foo.signature ?? "", /^function named\(/);
        assert.equal(fff.parent, param.symbol);
        assert.match(fff.signature ?? "", /^function named\(/);
        assert.equal(subclass.parent, param.symbol);
        assert.match(subclass.signature ?? "", /^class Named/);

        const imported = declarations.find(
          (fact) => fact.name === "imported" && fact.declKind === "function",
        );

        assert.ok(imported);
        assert.match(imported.signature ?? "", /^function imported\(/);

        const importedCall = facts.find(
          (fact) =>
            fact.role === "call" &&
            fact.name === "imported" &&
            !fact.object &&
            fact.parent === imported.symbol,
        );

        assert.ok(importedCall);

        assert.deepEqual(importedCall.origin, {
          file,
          symbol: imported.symbol,
        });

        const shadow = declarations.find((fact) => fact.name === "shadow");

        assert.ok(shadow);

        const parameter = declarations.find(
          (fact) =>
            fact.name === "named" &&
            fact.declKind === "parameter" &&
            fact.parent === shadow.symbol,
        );

        const shadowedRead = facts.find(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "named" &&
            fact.parent === shadow.symbol,
        );

        assert.ok(parameter);
        assert.ok(shadowedRead);

        assert.deepEqual(shadowedRead.origin, {
          file,
          symbol: parameter.symbol,
        });

        const control = declarations.find((fact) => fact.name === "control");

        const recursive = declarations.find(
          (fact) => fact.name === "same" && fact.parent === owner.symbol,
        );

        const external = declarations.find(
          (fact) => fact.name === "same" && !fact.parent,
        );

        assert.ok(control);
        assert.ok(recursive);
        assert.ok(external);
        assert.match(recursive.signature ?? "", /^function same\(/);

        const arrow = declarations.find(
          (fact) => fact.name === "same" && fact.parent === control.symbol,
        );

        assert.ok(arrow);
        assert.ok(arrow.signature?.endsWith("=>"));

        for (const binding of [recursive, arrow]) {
          const call = facts.find(
            (fact) =>
              fact.role === "call" &&
              fact.name === "same" &&
              !fact.object &&
              fact.parent === binding.symbol,
          );

          assert.ok(call);

          assert.deepEqual(call.origin, {
            file,
            symbol: binding === recursive ? recursive.symbol : external.symbol,
          });
        }

        for (const member of [foo, fff]) {
          const selfCall = facts.find(
            (fact) =>
              fact.role === "call" &&
              fact.name === "named" &&
              !fact.object &&
              fact.parent === member.symbol,
          );

          const call = facts.find(
            (fact) => fact.role === "call" && fact.name === member.name,
          );

          assert.ok(selfCall);
          assert.ok(call);
          assert.deepEqual(selfCall.origin, { file, symbol: member.symbol });
          assert.deepEqual(call.origin, { file, symbol: member.symbol });
        }

        const method = declarations.find(
          (fact) => fact.name === "method" && fact.parent === subclass.symbol,
        );

        assert.ok(method);

        const selfRead = facts.find(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "Named" &&
            fact.parent === method.symbol,
        );

        const construction = facts.find(
          (fact) => fact.role === "call" && fact.name === "Sub" && fact.isNew,
        );

        assert.ok(selfRead);
        assert.ok(construction);
        assert.deepEqual(selfRead.origin, { file, symbol: subclass.symbol });

        assert.deepEqual(construction.origin, {
          file,
          symbol: subclass.symbol,
        });

        const absent = facts.filter(
          (fact) =>
            fact.role === "call" &&
            (fact.object === "this" || fact.object === "this.param") &&
            (fact.name === "named" || fact.name === "Named"),
        );

        assert.equal(absent.length, 3);

        for (const call of absent) assert.equal(call.origin, undefined);

        assert.equal(
          declarations.filter((fact) => fact.parent === param.symbol).length,
          2,
        );
      },
    );
  });
}
