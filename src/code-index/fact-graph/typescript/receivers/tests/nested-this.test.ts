/** Вложенные области this сохраняют точного владельца глубоких свойств. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";
import type { Fact } from "../../../model/types.ts";

function withFacts(
  file: string,
  code: string,
  verify: (facts: Fact[]) => void,
): void {
  withFixture(
    {
      [file]: code,
      "tsconfig.json": JSON.stringify({
        compilerOptions: { target: "ESNext", allowJs: true, checkJs: true },
        include: ["**/*"],
      }),
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)[file]!.facts;

      verify(facts);
    },
  );
}

function member(facts: Fact[], owner: Fact, name: string): Fact {
  const matches = facts.filter(
    (fact) =>
      fact.role === "decl" &&
      fact.parent === owner.symbol &&
      fact.name === name,
  );

  assert.equal(
    matches.length,
    1,
    `${owner.name}.${name}`,
  );

  return matches[0]!;
}

function referenceAt(
  facts: Fact[],
  code: string,
  statement: string,
  name: string,
): Fact {
  const start = code.indexOf(statement);
  const offset = statement.lastIndexOf(name);

  assert.ok(start >= 0, statement);
  assert.ok(offset >= 0, name);

  const matches = facts.filter(
    (fact) =>
      fact.role === "ref" &&
      fact.name === name &&
      fact.name_start === start + offset,
  );

  assert.equal(
    matches.length,
    1,
    statement,
  );

  return matches[0]!;
}

for (const extension of ["js", "ts"]) {
  it(`does not infer an object's own fields for an explicit any this (${extension})`, () => {
    const annotation = extension === "js" ? "/** @this {any} */\n  " : "";
    const parameter = extension === "ts" ? "this: any" : "";

    const code = `const holder = {
  options: { nested: { value: 1 } },
  ${annotation}method(${parameter}) {
    const arrow = () => this.options.nested.value;
    return arrow();
  },
};
holder.method();`;

    withFacts(
      `explicit-this.${extension}`,
      code,
      (facts) => {
        const reference = referenceAt(
          facts,
          code,
          "const arrow = () => this.options.nested.value;",
          "value",
        );

        assert.equal(reference.origin, undefined);
      },
    );
  });
}

for (const extension of ["js", "ts"]) {
  it(`resolves deep instance reads and writes through multiple lexical arrows (${extension})`, () => {
    const file = `arrows.${extension}`;

    const code = `export class Box {
  options = { nested: { value: 1 } };
  run() {
    const outer = () => {
      const inner = () => {
        this.options.nested.value += 1;
        return this.options.nested.value;
      };
      return inner();
    };
    return outer();
  }
}
`;

    withFacts(
      file,
      code,
      (facts) => {
        const owner = facts.find((fact) => fact.declKind === "class");

        assert.ok(owner);

        const options = member(
          facts,
          owner,
          "options",
        );

        const nested = member(
          facts,
          options,
          "nested",
        );

        const value = member(
          facts,
          nested,
          "value",
        );

        for (const [statement, access] of [
          ["this.options.nested.value += 1;", "write"],
          ["return this.options.nested.value;", "read"],
        ] as const) {
          for (const target of [options, nested, value]) {
            const reference = referenceAt(
              facts,
              code,
              statement,
              target.name,
            );

            assert.deepEqual(reference.origin, { file, symbol: target.symbol });
            assert.equal(reference.originResolution?.target, "binding");
            assert.equal(reference.access, target === value ? access : "read");
          }
        }
      },
    );
  });

  it(`restores outer this after a dynamic function and a nested same-name class (${extension})`, () => {
    const file = `classes.${extension}`;

    const code = `export class Box {
  options = { nested: { value: 1 } };
  run() {
    function detached() {
      this.detachedOnly = 3;
      return this.options.nested.value;
    }
    class Box {
      options = { nested: { value: 2 } };
      run() {
        const own = () => () => this.options.nested.value;
        return own()();
      }
    }
    const after = () => () => this.options.nested.value;
    return new Box().run() + after()();
  }
}
`;

    withFacts(
      file,
      code,
      (facts) => {
        const classes = facts.filter(
          (fact) => fact.declKind === "class" && fact.name === "Box",
        );

        assert.equal(classes.length, 2);
        const [outer, inner] = classes;

        assert.ok(outer);
        assert.ok(inner);
        assert.notEqual(outer.symbol, inner.symbol);

        const outerOptions = member(
          facts,
          outer,
          "options",
        );

        const innerOptions = member(
          facts,
          inner,
          "options",
        );

        const outerValue = member(
          facts,
          member(
            facts,
            outerOptions,
            "nested",
          ),
          "value",
        );

        const innerValue = member(
          facts,
          member(
            facts,
            innerOptions,
            "nested",
          ),
          "value",
        );

        assert.notEqual(outerValue.symbol, innerValue.symbol);

        for (const [statement, target] of [
          ["const own = () => () => this.options.nested.value;", innerValue],
          ["const after = () => () => this.options.nested.value;", outerValue],
        ] as const) {
          const reference = referenceAt(
            facts,
            code,
            statement,
            "value",
          );

          assert.deepEqual(reference.origin, { file, symbol: target.symbol });
        }

        const detached = referenceAt(
          facts,
          code,
          "return this.options.nested.value;",
          "value",
        );

        assert.notEqual(detached.origin?.symbol, outerValue.symbol);
        assert.notEqual(detached.origin?.symbol, innerValue.symbol);

        assert.equal(
          facts.some(
            (fact) => fact.role === "decl" && fact.name === "detachedOnly",
          ),
          false,
        );
      },
    );
  });

  it(`separates object-method this and static arrows from the instance (${extension})`, () => {
    const file = `receivers.${extension}`;

    const code = `export class Box {
  options = { nested: { value: 1 } };
  static options = { nested: { value: 2 } };
  run() {
    const holder = {
      options: { nested: { value: 3 } },
      method() { return this.options.nested.value; },
      arrow: () => () => this.options.nested.value,
    };
    return holder.method() + holder.arrow()();
  }
  static run() {
    const inStatic = () => () => this.options.nested.value;
    return inStatic()();
  }
}
`;

    withFacts(
      file,
      code,
      (facts) => {
        const owner = facts.find((fact) => fact.declKind === "class");

        const holder = facts.find(
          (fact) => fact.role === "decl" && fact.name === "holder",
        );

        assert.ok(owner);
        assert.ok(holder);

        const options = facts.filter(
          (fact) => fact.parent === owner.symbol && fact.name === "options",
        );

        assert.equal(options.length, 2);

        const instance = options.find((fact) => fact.object === "this");

        const staticMember = options.find((fact) => fact.object !== "this");

        assert.ok(instance);
        assert.ok(staticMember);

        const targets = [
          [
            "method() { return this.options.nested.value; }",
            member(
              facts,
              holder,
              "options",
            ),
          ],
          ["arrow: () => () => this.options.nested.value,", instance],
          [
            "const inStatic = () => () => this.options.nested.value;",
            staticMember,
          ],
        ] as const;

        const symbols = new Set<string>();

        for (const [statement, optionsOwner] of targets) {
          const value = member(
            facts,
            member(
              facts,
              optionsOwner,
              "nested",
            ),
            "value",
          );

          const reference = referenceAt(
            facts,
            code,
            statement,
            "value",
          );

          assert.deepEqual(reference.origin, { file, symbol: value.symbol });
          symbols.add(value.symbol);
        }

        assert.equal(symbols.size, 3);
      },
    );
  });

  it(`distinguishes properties of a callable field from its returned object's properties (${extension})`, () => {
    const file = `call-results.${extension}`;

    const code = `const own = { nested: { value: 1 } };
const returned = { nested: { value: 2 } };
export class Box {
  fn = Object.assign(() => returned, own);
  run() {
    const stored = this.fn.nested.value;
    const produced = this.fn().nested.value;
    return stored + produced;
  }
}
`;

    withFacts(
      file,
      code,
      (facts) => {
        const own = facts.find(
          (fact) => fact.role === "decl" && fact.name === "own",
        );

        const returned = facts.find(
          (fact) => fact.role === "decl" && fact.name === "returned",
        );

        assert.ok(own);
        assert.ok(returned);

        const ownValue = member(
          facts,
          member(
            facts,
            own,
            "nested",
          ),
          "value",
        );

        const returnedValue = member(
          facts,
          member(
            facts,
            returned,
            "nested",
          ),
          "value",
        );

        const stored = referenceAt(
          facts,
          code,
          "const stored = this.fn.nested.value;",
          "value",
        );

        const produced = referenceAt(
          facts,
          code,
          "const produced = this.fn().nested.value;",
          "value",
        );

        assert.deepEqual(stored.origin, { file, symbol: ownValue.symbol });

        assert.deepEqual(produced.origin, {
          file,
          symbol: returnedValue.symbol,
        });

        assert.notEqual(stored.origin?.symbol, produced.origin?.symbol);
      },
    );
  });
}
