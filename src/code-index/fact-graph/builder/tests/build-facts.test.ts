/** Пайплайн: file-map → facts; call импортированного foo несёт origin.file соседа. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Checker } from "../../../ts-runtime/sync.ts";
import * as fs from "fs";
import os from "os";
import path from "path";
import { withFixture, withRepoFixtures } from "../../../../test/pipeline.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { buildFactsMap, buildFactsMaps } from "../build.ts";
import { preparsedOf } from "../../../run/snapshot/run.ts";
import {
  openIndex,
  readFactsMap,
  sqlFactsOfFile,
  writeRepo,
} from "../../../../sqlite/store.ts";
import { libCards } from "../../libraries/cards.ts";
import { buildRepoIndex } from "../../../file-graph/repo/repo-index.ts";

describe("buildFactsMap", () => {
  for (const extension of ["js", "ts"]) {
    for (const annotated of [false, true]) {
      it(`distinguishes returned methods from their factory (${extension}, annotated=${annotated})`, () => {
        const annotation =
          extension === "ts"
            ? ": { write: () => void; finish: () => void }"
            : "";

        const doc =
          extension === "js" && annotated
            ? "/** @returns {{ write: () => void, finish: () => void }} */\n"
            : "";

        const implementation = `${doc}export function createWriteLoop()${annotated ? annotation : ""} {
  const write = () => {};
  const finish = () => {};

  return { write, finish };
}`;

        withFixture(
          {
            [`b.${extension}`]: implementation,
            [`a.${extension}`]: `import { createWriteLoop } from "./b.${extension}";
const loop = createWriteLoop();
loop.write();
loop.finish();`,
          },
          (root) => {
            const { fileMap } = buildFileGraph(
              root,
              createJavascriptPack(root),
            );

            const facts = buildFactsMap(fileMap);
            const declarations = facts[`b.${extension}`]!.facts;

            const calls = facts[`a.${extension}`]!.facts.filter(
              (fact) => fact.role === "call",
            );

            assert.equal(calls.length, 3);

            for (const call of calls) {
              const declaration = declarations.find(
                (fact) =>
                  fact.role === "decl" &&
                  fact.declKind === "function" &&
                  fact.name === call.name,
              );

              assert.ok(declaration);

              if (annotated && call.name !== "createWriteLoop") {
                if (extension === "ts") {
                  const contract = declarations.find(
                    (fact) =>
                      fact.declKind === "variable" &&
                      fact.name === call.name &&
                      fact.span_start ===
                        implementation.indexOf(`${call.name}: () => void`),
                  );

                  assert.ok(contract);

                  assert.deepEqual(call.origin, {
                    file: "b.ts",
                    symbol: contract.symbol,
                  });

                  assert.deepEqual(call.originResolution, {
                    source: "typescript",
                    target: "contract",
                  });

                  assert.notEqual(call.origin?.symbol, declaration.symbol);
                }

                else {
                  assert.equal(call.originResolution, undefined);

                  assert.equal(
                    call.origin,
                    undefined,
                    `${call.name} has an unindexed JSDoc contract`,
                  );
                }

                assert.equal(call.lib, undefined);

                continue;
              }

              assert.deepEqual(call.origin, {
                file: `b.${extension}`,
                symbol: declaration.symbol,
              });

              assert.deepEqual(call.originResolution, {
                source:
                  call.name === "createWriteLoop" ? "import" : "typescript",
                target: "declaration",
              });
            }
          },
        );
      });
    }
  }

  for (const extension of ["js", "ts"]) {
    it(`keeps returned aliases, shadowed names and callback bindings distinct (${extension})`, () => {
      withFixture(
        {
          [`b.${extension}`]: `export function write() {}
export function createWriteLoop() {
  const write = (() => {});
  const finish = (function () {});

  return { write, finish };
}`,
          [`a.${extension}`]: `import { createWriteLoop as make } from "./b.${extension}";
const loop = make();
const alias = loop;
alias.write();
alias.finish();
export function apply(write${extension === "ts" ? ": () => void" : ""}) { write(); }`,
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

          const facts = buildFactsMap(fileMap);
          const implementation = facts[`b.${extension}`]!.facts;
          const application = facts[`a.${extension}`]!.facts;

          const source = fs.readFileSync(
            path.join(root, `b.${extension}`),
            "utf8",
          );

          for (const name of ["write", "finish"]) {
            const expression = name === "write" ? "() => {}" : "function () {}";
            const position = source.indexOf(expression);

            assert(position >= 0);

            const declaration = implementation.find(
              (fact) =>
                fact.role === "decl" &&
                fact.span_start === position &&
                fact.declKind === "function" &&
                fact.inFunction === "createWriteLoop",
            );

            const call = application.find(
              (fact) =>
                fact.role === "call" &&
                fact.name === name &&
                fact.object === "alias",
            );

            assert.ok(declaration);
            assert.ok(call);

            assert.deepEqual(call.origin, {
              file: `b.${extension}`,
              symbol: declaration.symbol,
            });
          }

          const callback = application.find(
            (fact) =>
              fact.role === "decl" &&
              fact.name === "write" &&
              fact.declKind === "parameter",
          );

          const callbackCall = application.find(
            (fact) =>
              fact.role === "call" &&
              fact.name === "write" &&
              fact.inFunction === "apply",
          );

          assert.ok(callback);

          assert.deepEqual(callbackCall?.origin, {
            file: `a.${extension}`,
            symbol: callback.symbol,
          });
        },
      );
    });

    it(`does not substitute a same-name factory for an anonymous callable contract (${extension})`, () => {
      const signature = extension === "ts" ? ": { foo: () => void }" : "";

      const doc =
        extension === "js" ? "/** @returns {{ foo: () => void }} */\n" : "";

      const implementation = `${doc}export function foo()${signature} { return { foo: () => {} }; }`;

      withFixture(
        {
          [`b.${extension}`]: implementation,
          [`a.${extension}`]: `import { foo } from "./b.${extension}";\nfoo().foo();`,
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

          const facts = buildFactsMap(fileMap);
          const declarations = facts[`b.${extension}`]?.facts;
          const application = facts[`a.${extension}`]?.facts;
          assert.ok(declarations && application);

          const calls = application.filter((fact) => fact.role === "call");

          const factory = declarations.find(
            (fact) =>
              fact.role === "decl" &&
              fact.declKind === "function" &&
              fact.name === "foo" &&
              !fact.parent,
          );

          const factoryCall = calls.find((call) => !call.object);

          const memberCall = calls.find((call) => call.object);

          assert.equal(calls.length, 2);
          assert.ok(factory && factoryCall && memberCall);

          assert.deepEqual(factoryCall.origin, {
            file: `b.${extension}`,
            symbol: factory.symbol,
          });

          assert.notEqual(memberCall.origin?.symbol, factory.symbol);

          if (extension === "ts") {
            const contract = declarations.find(
              (fact) =>
                fact.declKind === "variable" &&
                fact.span_start === implementation.indexOf("foo: () => void"),
            );

            assert.ok(contract);

            assert.deepEqual(memberCall.origin, {
              file: "b.ts",
              symbol: contract.symbol,
            });

            assert.equal(memberCall.originResolution?.target, "contract");
          }

          else assert.equal(memberCall.origin, undefined);

          assert.equal(memberCall.lib, undefined);
        },
      );
    });

    it(`resolves each same-name member call at its own AST position (${extension})`, () => {
      const code = [
        "export class A { foo() {} }",
        "export class B { foo() {} }",
        "const a = new A();",
        "const b = new B();",
        "a.foo(); b.foo();",
        "a",
        "  .foo(); b",
        "  .foo();",
      ].join("\n");

      withFixture({ [`a.${extension}`]: code }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[`a.${extension}`]!.facts;

        const targets = new Map(
          facts
            .filter((fact) => fact.role === "decl" && fact.name === "foo")
            .map((fact) => [fact.inClass, fact.symbol]),
        );

        const calls = facts.filter(
          (fact) => fact.role === "call" && fact.name === "foo",
        );

        assert.equal(calls.length, 4);

        assert.deepEqual(
          calls.map((fact) => fact.origin),
          ["A", "B", "A", "B"].map((name) => ({
            file: `a.${extension}`,
            symbol: targets.get(name),
          })),
        );

        const db = openIndex(path.join(root, "index.sqlite"));

        try {
          const factsMap = { [`a.${extension}`]: { facts } };

          writeRepo(
            db,
            "app",
            {
              fileMap,
              factsMap,
              gitMap: {
                commits: {},
                blame: {},
                decl_lines: {},
                sha_points: {},
              },
              issueMap: { issues: {}, commit_issue: {} },
              chunkMap: { chunks: [] },
            },
            { root, at: "t" },
          );

          assert.deepEqual(readFactsMap(db, "app"), factsMap);

          assert.deepEqual(
            sqlFactsOfFile({ db, repo: "app" }, `a.${extension}`),
            facts,
          );
        }

        finally {
          db.close();
        }
      });
    });
  }

  for (const extension of ["js", "ts"]) {
    for (const foreign of [false, true]) {
      for (const initializer of ["() => {}", "function () {}"]) {
        const title = `resolves inline object function ${initializer} (${extension}, foreign=${foreign})`;

        it(title, () => {
          const implementation = {
            [`b.${extension}`]: `export const foo = () => { return { bar: ${initializer} }; };`,
          };

          const application = {
            "a.tsx": `import { foo } from "${foreign ? "lib" : `./b.${extension}`}";\nfoo().bar();`,
          };

          const repositories: Record<string, Record<string, string>> = foreign
            ? {
                lib: {
                  ...implementation,
                  [`index.${extension}`]: `export { foo } from "./b.${extension}";`,
                },
                app: application,
              }
            : { app: { ...implementation, ...application } };

          withRepoFixtures(repositories, (directories) => {
            const index = buildRepoIndex(
              Object.entries(directories).map(([name, directory]) => ({
                name,
                path: directory,
              })),
              createJavascriptPack,
            );

            const maps = buildFactsMaps(index.snapshots);
            const targetRepo = foreign ? "lib" : "app";
            const declarations = maps[targetRepo]![`b.${extension}`]!.facts;

            const target = declarations.find(
              (fact) => fact.role === "decl" && fact.name === "bar",
            );

            const call = maps.app!["a.tsx"]!.facts.find(
              (fact) => fact.role === "call" && fact.name === "bar",
            );

            assert.equal(target?.declKind, "function");
            assert.equal(target?.inFunction, "foo");
            assert.ok(call, "member call in consumer");

            assert.deepEqual(call.origin, {
              file: `b.${extension}`,
              symbol: target!.symbol,
              ...(foreign ? { repo: "lib" } : {}),
            });
          });
        });
      }
    }
  }

  for (const extension of ["js", "ts"]) {
    it(`keeps symbols and parents distinct across repeated callbacks (${extension})`, () => {
      const count = 128;

      const callbacks = Array.from(
        { length: count },
        () => "xs.map((value) => value);",
      );

      withFixture(
        { [`a.${extension}`]: `function foo(xs) { ${callbacks.join("\n")} }` },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

          const facts = buildFactsMap(fileMap, { deferTypes: true })[
            `a.${extension}`
          ]!.facts;

          const declarations = new Map(
            facts
              .filter((fact) => fact.role === "decl")
              .map((fact) => [fact.symbol, fact]),
          );

          const references = facts.filter(
            (fact) => fact.role === "ref" && fact.name === "value",
          );

          assert.equal(references.length, count);

          assert.equal(
            new Set(references.map((fact) => fact.parent)).size,
            count,
          );

          for (const reference of references) {
            const parameter = declarations.get(reference.origin?.symbol ?? "");
            const parent = declarations.get(reference.parent ?? "");

            assert.equal(parameter?.declKind, "parameter");
            assert.equal(parameter?.line, reference.line);
            assert.equal(parameter?.parent, reference.parent);
            assert.equal(parent?.declKind, "function");
            assert.ok(parent?.symbol.endsWith(`/${parent.span_start}`));
          }
        },
      );
    });

    it(`resolves a wide file with colliding parameter names without TSC (${extension})`, () => {
      const count = 128;
      const source: string[] = [];

      for (let index = 0; index < count; index++) {
        source.push(
          `function foo${index}(value) { const local${index} = value; return local${index}; }`,
          `foo${index}(0);`,
        );
      }

      withFixture({ [`a.${extension}`]: source.join("\n") }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap, { deferTypes: true });
        const facts = factsMap[`a.${extension}`]!.facts;

        const declarations = new Map(
          facts
            .filter((fact) => fact.role === "decl")
            .map((fact) => [fact.symbol, fact]),
        );

        let resolved = 0;

        for (const fact of facts) {
          if (fact.role !== "call" && fact.role !== "ref") continue;

          assert.equal(fact.origin?.file, `a.${extension}`);
          const target = declarations.get(fact.origin?.symbol ?? "");

          assert.ok(target, fact.symbol);
          assert.equal(target.name, fact.name);

          if (fact.role === "ref")
            assert.equal(target.inFunction, fact.inFunction);

          resolved++;
        }

        assert.equal(resolved, count * 3);
      });
    });
  }

  it("call foo in a.ts has origin.file = b.ts", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-map-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.ts"),
        'import { foo } from "./b.ts";\nfoo();\n',
      );

      fs.writeFileSync(path.join(root, "b.ts"), "export function foo() {}\n");

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      assert.ok(fileMap["a.ts"]);
      assert.ok(fileMap["b.ts"]);

      const fooCall = factsMap["a.ts"]?.facts.find(
        (f) => f.role === "call" && f.name === "foo",
      );

      assert.ok(fooCall, "call foo in importer");
      assert.equal(fooCall.origin?.file, "b.ts");
      assert.equal(fooCall.likely, "imported");
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("new C and C.meth are this-class when C is a class in the same file", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-class-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.ts"),
        "export class C { meth() {} }\nnew C().meth();\n",
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.ts"]?.facts ?? [];

      const classDecl = facts.find(
        (f) => f.role === "decl" && f.name === "C" && f.declKind === "class",
      );

      const ctor = facts.find(
        (f) => f.role === "call" && f.name === "C" && f.isNew,
      );

      assert.ok(classDecl, "decl C");
      assert.equal(ctor?.likely, "this-class");
      assert.equal(ctor?.origin?.file, "a.ts");
      assert.equal(ctor?.origin?.symbol, classDecl.symbol);

      const meth = facts.find((f) => f.role === "call" && f.name === "meth");

      assert.equal(meth?.likely, "this-class");
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("call bar from import { foo as bar } has origin of foo in b.js", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-alias-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        'import { foo as bar } from "./b.js";\nbar();\n',
      );

      fs.writeFileSync(path.join(root, "b.js"), "export function foo() {}\n");

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      assert.deepEqual(fileMap["a.js"]?.out, [
        { to: "b.js", specifiers: ["foo"], kind: "import", line: 1 },
      ]);

      const fooDecl = factsMap["b.js"]?.facts.find(
        (f) =>
          f.role === "decl" && f.name === "foo" && f.declKind === "function",
      );

      const barCall = factsMap["a.js"]?.facts.find(
        (f) => f.role === "call" && f.name === "bar",
      );

      assert.ok(fooDecl, "decl foo in b.js");
      assert.ok(barCall, "call bar in a.js");
      assert.equal(barCall.origin?.file, "b.js");
      assert.equal(barCall.origin?.symbol, fooDecl.symbol);
      assert.equal(barCall.likely, "imported");
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("origin.symbol is file-map id a.js///foo/function, not absPath", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-symbol-id-"));

    try {
      fs.writeFileSync(path.join(root, "a.js"), "function foo() {}\nfoo();\n");

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];
      const absPath = fileMap["a.js"]?.absPath ?? "";

      const fooDecl = facts.find(
        (f) =>
          f.role === "decl" && f.name === "foo" && f.declKind === "function",
      );

      const fooCall = facts.find((f) => f.role === "call" && f.name === "foo");

      assert.ok(fooDecl, "decl foo");
      assert.ok(fooCall, "call foo");
      assert.equal(fooDecl.symbol, "a.js///foo/function");
      assert.equal(fooCall.origin?.file, "a.js");
      assert.equal(fooCall.origin?.symbol, "a.js///foo/function");
      assert.notEqual(fooDecl.symbol.startsWith(absPath), true);
      assert.equal(fooDecl.symbol.includes(root), false);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("const foo = 1 span is variable_declarator, name and initializer", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-var-span-"));

    try {
      const code = "const foo = 1;\n";
      fs.writeFileSync(path.join(root, "a.js"), code);

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const foo = factsMap["a.js"]?.facts.find(
        (f) =>
          f.role === "decl" && f.name === "foo" && f.declKind === "variable",
      );

      assert.ok(foo, "decl foo");
      assert.equal(foo.line, 1);
      assert.equal(foo.span_start, code.indexOf("foo"));
      const slice = code.slice(foo.span_start, foo.span_end);
      assert.equal(slice, "foo = 1");
      assert.ok(slice.includes("foo"));
      assert.ok(slice.includes("1"));
      assert.equal(slice.includes("const"), false);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("foo span_start includes JSDoc when /** precedes function foo", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-jsdoc-span-"));

    try {
      const code = "/** docs */\nfunction foo() { return 1 }\n";
      fs.writeFileSync(path.join(root, "a.js"), code);

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const foo = factsMap["a.js"]?.facts.find(
        (f) =>
          f.role === "decl" && f.name === "foo" && f.declKind === "function",
      );

      assert.ok(foo, "decl foo");
      assert.equal(foo.span_start, code.indexOf("/**"));
      const slice = code.slice(foo.span_start, foo.span_end);
      assert.equal(slice.startsWith("/**"), true);
      assert.ok(slice.includes("function foo"));
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("same-file foo() has origin.symbol of that decl", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-local-"));

    try {
      fs.writeFileSync(path.join(root, "a.js"), "function foo() {}\nfoo();\n");

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const fooDecl = facts.find(
        (f) =>
          f.role === "decl" && f.name === "foo" && f.declKind === "function",
      );

      const fooCall = facts.find((f) => f.role === "call" && f.name === "foo");

      assert.ok(fooDecl, "decl foo");
      assert.ok(fooCall, "call foo");
      assert.equal(fooCall.origin?.file, "a.js");
      assert.equal(fooCall.origin?.symbol, fooDecl.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("same-file h() of parameter h has origin.symbol of that decl", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-param-"));

    try {
      fs.writeFileSync(path.join(root, "a.js"), "function apply(h) { h(); }\n");

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const param = facts.find(
        (f) =>
          f.role === "decl" && f.name === "h" && f.declKind === "parameter",
      );

      const call = facts.find(
        (f) => f.role === "call" && f.name === "h" && !f.object,
      );

      assert.ok(param, "decl parameter h");
      assert.ok(call, "call h");
      assert.equal(call.origin?.file, "a.js");
      assert.equal(call.origin?.symbol, param.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("h() in apply origins that parameter, not the earlier idle(h)", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-param-twin-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        "function idle(h) { return 1 }\nfunction apply(h) { h(); }\n",
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const idle = facts.find(
        (f) =>
          f.role === "decl" &&
          f.name === "h" &&
          f.declKind === "parameter" &&
          f.inFunction === "idle",
      );

      const apply = facts.find(
        (f) =>
          f.role === "decl" &&
          f.name === "h" &&
          f.declKind === "parameter" &&
          f.inFunction === "apply",
      );

      const call = facts.find(
        (f) => f.role === "call" && f.name === "h" && !f.object,
      );

      assert.ok(idle, "decl parameter h in idle");
      assert.ok(apply, "decl parameter h in apply");
      assert.equal(idle.symbol, "a.js//idle/h/parameter");
      assert.equal(apply.symbol, "a.js//apply/h/parameter");
      assert.ok(call, "call h");
      assert.equal(call.origin?.file, "a.js");
      assert.equal(call.origin?.symbol, "a.js//apply/h/parameter");
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("ref h inside inner origins apply parameter, not a missing origin", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-param-nested-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        "function apply(h) { function inner() { return h; } }\n",
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const param = facts.find(
        (f) =>
          f.role === "decl" &&
          f.name === "h" &&
          f.declKind === "parameter" &&
          f.inFunction === "apply",
      );

      const ref = facts.find(
        (f) => f.role === "ref" && f.name === "h" && f.inFunction === "inner",
      );

      assert.equal(param?.symbol, "a.js//apply/h/parameter");
      assert.ok(ref, "ref h inside inner");
      assert.equal(ref.access, "read");
      assert.equal(ref.origin?.file, "a.js");
      assert.equal(ref.origin?.symbol, "a.js//apply/h/parameter");
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("ref n stays on its parameter and on each function's const, not the earlier variable", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-local-n-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        "function outer() { xs.reduce((n) => n); const n = 1; n; }\nfunction later() { let n = 0; n; }\n",
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const arrow = facts.find(
        (f) =>
          f.role === "decl" &&
          f.name === "n" &&
          f.declKind === "parameter" &&
          f.inFunction === "anonymous",
      );

      const outerN = facts.find(
        (f) =>
          f.role === "decl" &&
          f.name === "n" &&
          f.declKind === "variable" &&
          f.inFunction === "outer",
      );

      const laterN = facts.find(
        (f) =>
          f.role === "decl" &&
          f.name === "n" &&
          f.declKind === "variable" &&
          f.inFunction === "later",
      );

      const arrowRef = facts.find(
        (f) =>
          f.role === "ref" && f.name === "n" && f.inFunction === "anonymous",
      );

      const outerRef = facts.find(
        (f) => f.role === "ref" && f.name === "n" && f.inFunction === "outer",
      );

      const laterRef = facts.find(
        (f) => f.role === "ref" && f.name === "n" && f.inFunction === "later",
      );

      assert.ok(arrow, "decl parameter n");
      assert.ok(outerN, "decl const n in outer");
      assert.ok(laterN, "decl let n in later");
      assert.ok(arrowRef, "ref n in arrow");
      assert.ok(outerRef, "ref n in outer");
      assert.ok(laterRef, "ref n in later");
      assert.equal(arrowRef.origin?.file, "a.js");
      assert.equal(arrowRef.origin?.symbol, arrow.symbol);
      assert.equal(outerRef.origin?.symbol, outerN.symbol);
      assert.equal(laterRef.origin?.symbol, laterN.symbol);
      assert.notEqual(laterRef.origin?.symbol, outerN.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("two const x in apply get span_start symbols; the first read stays on the first", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-var-twin-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        "function apply() { { const x = 1; x; } { const x = 2; x; } }\n",
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const decls = facts.filter(
        (f) => f.role === "decl" && f.name === "x" && f.declKind === "variable",
      );

      const refs = facts.filter((f) => f.role === "ref" && f.name === "x");

      assert.equal(decls.length, 2);
      assert.equal(refs.length, 2);
      const first = decls[0]!;
      const second = decls[1]!;
      assert.equal(first.symbol, `a.js//apply/x/variable/${first.span_start}`);

      assert.equal(
        second.symbol,
        `a.js//apply/x/variable/${second.span_start}`,
      );

      assert.notEqual(first.symbol, second.symbol);
      assert.equal(refs[0]?.origin?.file, "a.js");
      assert.equal(refs[0]?.origin?.symbol, first.symbol);
      assert.equal(refs[1]?.origin?.symbol, second.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("two anonymous arrow parameters get span_start symbols; name h finds both", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-arrow-twin-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        "function apply(xs, ys) { xs.map((h) => h); ys.map((h) => h); }\n",
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const decls = facts.filter(
        (f) =>
          f.role === "decl" && f.name === "h" && f.declKind === "parameter",
      );

      const refs = facts.filter((f) => f.role === "ref" && f.name === "h");

      assert.equal(decls.length, 2);
      assert.equal(refs.length, 2);
      const first = decls[0]!;
      const second = decls[1]!;
      assert.equal(first.name, "h");
      assert.equal(second.name, "h");

      assert.equal(
        first.symbol,
        `a.js//anonymous/h/parameter/${first.span_start}`,
      );

      assert.equal(
        second.symbol,
        `a.js//anonymous/h/parameter/${second.span_start}`,
      );

      assert.notEqual(first.symbol, second.symbol);
      assert.equal(refs[0]?.origin?.file, "a.js");
      assert.equal(refs[0]?.origin?.symbol, first.symbol);
      assert.equal(refs[1]?.origin?.symbol, second.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("this.meth and new C().meth origin is C.meth, not twin D.meth", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-meth-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        [
          "class C { meth() { this.meth(); } }",
          "class D { meth() {} }",
          "new C().meth();",
          "new D().meth();",
          "",
        ].join("\n"),
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const cMeth = facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "C",
      );

      const dMeth = facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "D",
      );

      assert.ok(cMeth && dMeth, "decl meth on C and D");
      assert.notEqual(cMeth.symbol, dMeth.symbol);

      const thisCall = facts.find(
        (f) =>
          f.role === "call" &&
          f.name === "meth" &&
          f.object === "this" &&
          f.inClass === "C",
      );

      assert.ok(thisCall, "this.meth in C");
      assert.equal(thisCall.origin?.file, "a.js");
      assert.equal(thisCall.origin?.symbol, cMeth.symbol);
      assert.notEqual(thisCall.origin?.symbol, dMeth.symbol);

      const newC = facts.find(
        (f) => f.role === "call" && f.name === "meth" && f.object === "C",
      );

      assert.ok(newC, "new C().meth");
      assert.equal(newC.origin?.file, "a.js");
      assert.equal(newC.origin?.symbol, cMeth.symbol);
      assert.notEqual(newC.origin?.symbol, dMeth.symbol);

      const newD = facts.find(
        (f) => f.role === "call" && f.name === "meth" && f.object === "D",
      );

      assert.ok(newD, "new D().meth");
      assert.equal(newD.origin?.symbol, dMeth.symbol);
      assert.notEqual(newD.origin?.symbol, cMeth.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("type ref Foo in b.ts has origin of export type Foo in a.ts", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-type-"));

    try {
      fs.writeFileSync(path.join(root, "a.ts"), "export type Foo = number;\n");

      fs.writeFileSync(
        path.join(root, "b.ts"),
        'import type { Foo } from "./a.ts";\nconst x: Foo = 1 as Foo;\nconst z: Foo<T> = x;\n',
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const fooDecl = factsMap["a.ts"]?.facts.find(
        (f) => f.role === "decl" && f.name === "Foo" && f.declKind === "type",
      );

      assert.ok(fooDecl, "decl type Foo in a.ts");

      const typeUses = (factsMap["b.ts"]?.facts ?? []).filter(
        (f) => f.role === "type" && f.name === "Foo",
      );

      assert.ok(typeUses.length >= 3, "x: Foo, as Foo, Foo<T>");

      for (const use of typeUses) {
        assert.equal(use.origin?.file, "a.ts");
        assert.equal(use.origin?.symbol, fooDecl.symbol);
        assert.equal(use.likely, "imported");
      }
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("type ref Foo in b.ts has origin of export interface Foo in a.ts", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-iface-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.ts"),
        "export interface Foo { n: number }\n",
      );

      fs.writeFileSync(
        path.join(root, "b.ts"),
        'import type { Foo } from "./a.ts";\nconst x: Foo = { n: 1 };\n',
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const fooDecl = factsMap["a.ts"]?.facts.find(
        (f) => f.role === "decl" && f.name === "Foo" && f.declKind === "type",
      );

      const typeUse = factsMap["b.ts"]?.facts.find(
        (f) => f.role === "type" && f.name === "Foo",
      );

      assert.ok(fooDecl, "decl interface Foo in a.ts");
      assert.ok(typeUse, "type Foo in b.ts");
      assert.equal(typeUse.origin?.file, "a.ts");
      assert.equal(typeUse.origin?.symbol, fooDecl.symbol);
      assert.equal(typeUse.likely, "imported");
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("type role usages (union, enum, typeof) keep origin of the type decl", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-types-all-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.ts"),
        "export type Foo = number;\nexport type Bar = string;\nexport enum E { A }\n",
      );

      fs.writeFileSync(
        path.join(root, "b.ts"),
        [
          'import type { Foo, Bar } from "./a.ts";',
          'import { E } from "./a.ts";',
          "type U = Foo | Bar;",
          "type A = Foo[];",
          "const x: E = E.A;",
          "type Q = typeof E;",
          "",
        ].join("\n"),
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const a = factsMap["a.ts"]?.facts ?? [];
      const b = factsMap["b.ts"]?.facts ?? [];

      const foo = a.find(
        (f) => f.role === "decl" && f.name === "Foo" && f.declKind === "type",
      );

      const bar = a.find(
        (f) => f.role === "decl" && f.name === "Bar" && f.declKind === "type",
      );

      const en = a.find(
        (f) => f.role === "decl" && f.name === "E" && f.declKind === "type",
      );

      assert.ok(foo && bar && en, "type decls in a.ts");

      const typeFoo = b.filter((f) => f.role === "type" && f.name === "Foo");

      const typeBar = b.filter((f) => f.role === "type" && f.name === "Bar");

      const typeE = b.filter((f) => f.role === "type" && f.name === "E");

      assert.ok(typeFoo.length >= 2, "Foo | Bar and Foo[]");
      assert.ok(typeBar.length >= 1, "Foo | Bar");
      assert.ok(typeE.length >= 2, "x: E and typeof E");

      for (const use of typeFoo) {
        assert.equal(use.origin?.symbol, foo.symbol);
      }

      for (const use of typeBar) {
        assert.equal(use.origin?.symbol, bar.symbol);
      }

      for (const use of typeE) {
        assert.equal(use.origin?.symbol, en.symbol);
      }

      assert.equal(
        b.some((f) => f.role === "call" && f.name === "Foo"),
        false,
      );
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("obj.x origin is decl x of type Foo", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-prop-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.ts"),
        "export type Foo = { x: string };\n",
      );

      fs.writeFileSync(
        path.join(root, "b.ts"),
        [
          'import type { Foo } from "./a.ts";',
          'function bar(): Foo { return { x: "a" }; }',
          "const o = bar();",
          "o.x;",
          "",
        ].join("\n"),
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const xDecl = factsMap["a.ts"]?.facts.find(
        (f) => f.role === "decl" && f.name === "x" && f.declKind === "variable",
      );

      const xRef = factsMap["b.ts"]?.facts.find(
        (f) => f.role === "ref" && f.name === "x",
      );

      assert.ok(xDecl, "decl x on Foo");
      assert.ok(xRef, "ref x in b.ts");
      assert.equal(xRef.origin?.file, "a.ts");
      assert.equal(xRef.origin?.symbol, xDecl.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("method override stamps overrides to base symbol without origin holes", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-override-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        "export class C { meth() {} }\n",
      );

      fs.writeFileSync(
        path.join(root, "b.js"),
        'import { C } from "./a.js";\nclass D extends C { meth() {} }\n',
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const base = factsMap["a.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "C",
      );

      const own = factsMap["b.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "D",
      );

      assert.ok(base, "decl C.meth");
      assert.ok(own, "decl D.meth");
      assert.equal(own.overrides, base.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("extractOnly does not restamp a stable file whose overrides is still the name", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-tsc-skip-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        "export class C { meth() {} }\n",
      );

      fs.writeFileSync(
        path.join(root, "b.js"),
        'import { C } from "./a.js";\nclass D extends C { meth() {} }\n',
      );

      fs.writeFileSync(
        path.join(root, "c.js"),
        "export function bar() { return 1; }\n",
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const full = buildFactsMap(fileMap);

      const base = full["a.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "C",
      );

      assert.ok(base?.symbol, "decl C.meth");

      const seed = JSON.parse(JSON.stringify(full)) as typeof full;

      const seeded = seed["b.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "D",
      );

      assert.ok(seeded, "decl D.meth");
      seeded.overrides = "meth";

      const skipped = buildFactsMap(fileMap, {
        extractOnly: new Set(["c.js"]),
        seedFacts: seed,
      });

      const kept = skipped["b.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "D",
      );

      assert.equal(kept?.overrides, "meth");

      assert.ok(
        skipped["c.js"]?.facts.some(
          (f) => f.role === "decl" && f.name === "bar",
        ),
      );

      const restamped = buildFactsMap(fileMap, {
        extractOnly: new Set(["b.js"]),
        seedFacts: seed,
      });

      const again = restamped["b.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "D",
      );

      assert.equal(again?.overrides, base.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("override chain stamps immediate base, not the root", () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "facts-override-chain-"),
    );

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        "export class C { meth() {} }\n",
      );

      fs.writeFileSync(
        path.join(root, "b.js"),
        'import { C } from "./a.js";\nexport class D extends C { meth() {} }\n',
      );

      fs.writeFileSync(
        path.join(root, "c.js"),
        'import { D } from "./b.js";\nclass E extends D { meth() {} }\n',
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const cMeth = factsMap["a.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "C",
      );

      const dMeth = factsMap["b.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "D",
      );

      const eMeth = factsMap["c.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "meth" && f.inClass === "E",
      );

      assert.ok(cMeth && dMeth && eMeth, "decl meth on C D E");
      assert.equal(dMeth.overrides, cMeth.symbol);
      assert.equal(eMeth.overrides, dMeth.symbol);
      assert.notEqual(eMeth.overrides, cMeth.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("new method in subclass has no overrides after stamp", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-override-new-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        "export class C { meth() {} }\n",
      );

      fs.writeFileSync(
        path.join(root, "b.js"),
        'import { C } from "./a.js";\nclass D extends C { other() {} }\n',
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const other = factsMap["b.js"]?.facts.find(
        (f) =>
          f.role === "decl" && f.name === "other" && f.declKind === "method",
      );

      assert.ok(other, "decl D.other");
      assert.equal(other.overrides, undefined);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("second dfs1() origins that decl, not the first function in the file", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-dfs-scope-"));

    try {
      const body = (name: string) =>
        [
          `export function ${name}(nodes: string[]) {`,
          "  const seen = new Set<string>();",
          "  const dfs1 = (u: string) => {",
          "    seen.add(u);",
          "    for (const v of nodes) {",
          "      if (!seen.has(v)) dfs1(v);",
          "    }",
          "  };",
          "  for (const id of nodes) if (!seen.has(id)) dfs1(id);",
          "}",
        ].join("\n");

      fs.writeFileSync(
        path.join(root, "a.ts"),
        `${body("outer")}\n${body("later")}\n`,
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.ts"]?.facts ?? [];

      const laterDecl = facts.find(
        (f) =>
          f.role === "decl" && f.name === "dfs1" && f.inFunction === "later",
      );

      const firstDecl = facts.find(
        (f) =>
          f.role === "decl" && f.name === "dfs1" && f.inFunction === "outer",
      );

      const inner = facts.find(
        (f) =>
          f.role === "call" &&
          f.name === "dfs1" &&
          f.parent === laterDecl?.symbol,
      );

      const outer = facts.find(
        (f) =>
          f.role === "call" && f.name === "dfs1" && f.inFunction === "later",
      );

      assert.ok(laterDecl, "decl dfs1 in later");
      assert.ok(firstDecl, "decl dfs1 in outer");
      assert.notEqual(laterDecl.symbol, firstDecl.symbol);
      assert.ok(inner, "dfs1() inside the second arrow");
      assert.ok(outer, "dfs1() in later");
      assert.equal(inner.origin?.file, "a.ts");
      assert.equal(inner.origin?.symbol, laterDecl.symbol);
      assert.equal(outer.origin?.symbol, laterDecl.symbol);
      assert.notEqual(outer.origin?.symbol, firstDecl.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("dfs1() inside nested function origins that outer const, not the first in the file", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-dfs-inner-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        [
          "function outer() {",
          "  const dfs1 = () => {}",
          "}",
          "function later() {",
          "  const dfs1 = () => {}",
          "  function inner() {",
          "    dfs1()",
          "  }",
          "}",
          "",
        ].join("\n"),
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const later = facts.find(
        (f) =>
          f.role === "decl" && f.name === "later" && f.declKind === "function",
      );

      const inner = facts.find(
        (f) =>
          f.role === "decl" && f.name === "inner" && f.declKind === "function",
      );

      const laterDecl = facts.find(
        (f) =>
          f.role === "decl" && f.name === "dfs1" && f.inFunction === "later",
      );

      const firstDecl = facts.find(
        (f) =>
          f.role === "decl" && f.name === "dfs1" && f.inFunction === "outer",
      );

      const call = facts.find((f) => f.role === "call" && f.name === "dfs1");

      assert.ok(later?.symbol, "decl later");
      assert.ok(inner, "decl inner");
      assert.ok(laterDecl, "decl dfs1 in later");
      assert.ok(firstDecl, "decl dfs1 in outer");
      assert.equal(inner.parent, later.symbol);
      assert.equal(laterDecl.parent, later.symbol);
      assert.ok(call, "dfs1() inside inner");
      assert.equal(call.parent, inner.symbol);
      assert.equal(call.origin?.symbol, laterDecl.symbol);
      assert.notEqual(call.origin?.symbol, firstDecl.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("export { a } from does not emit ref a; reexport edge stays", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-reexport-ref-"));

    try {
      fs.writeFileSync(path.join(root, "a.js"), "export const a = 1\n");

      fs.writeFileSync(
        path.join(root, "barrel.js"),
        'export { a } from "./a.js"\n',
      );

      fs.writeFileSync(path.join(root, "c.js"), "const a = 1\nexport { a }\n");

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const barrel = factsMap["barrel.js"]?.facts ?? [];
      const local = factsMap["c.js"]?.facts ?? [];

      const decl = factsMap["a.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "a" && f.declKind === "variable",
      );

      assert.ok(decl, "decl a in a.js");

      assert.equal(
        barrel.some((f) => f.role === "ref" && f.name === "a"),
        false,
      );

      assert.equal(
        local.some((f) => f.role === "ref" && f.name === "a"),
        true,
      );

      assert.equal(
        fileMap["barrel.js"]?.out.some(
          (e) =>
            e.kind === "reexport" &&
            e.to === "a.js" &&
            e.specifiers.includes("a"),
        ),
        true,
      );
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("import { b } from barrel export { a as b } origins decl a", () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "facts-reexport-alias-"),
    );

    try {
      fs.writeFileSync(path.join(root, "a.js"), "export function a() {}\n");

      fs.writeFileSync(
        path.join(root, "barrel.js"),
        'export { a as b } from "./a.js"\n',
      );

      fs.writeFileSync(
        path.join(root, "c.js"),
        'import { b } from "./barrel.js";\nb();\n',
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const decl = factsMap["a.js"]?.facts.find(
        (f) => f.role === "decl" && f.name === "a" && f.declKind === "function",
      );

      const call = factsMap["c.js"]?.facts.find(
        (f) => f.role === "call" && f.name === "b",
      );

      assert.ok(decl, "decl a in a.js");

      assert.equal(
        fileMap["barrel.js"]?.out.some(
          (e) =>
            e.kind === "reexport" &&
            e.to === "a.js" &&
            e.specifiers.includes("b"),
        ),
        true,
      );

      assert.ok(call, "call b");
      assert.equal(call.origin?.file, "a.js");
      assert.equal(call.origin?.symbol, decl.symbol);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("buildFactsMaps", () => {
  it("one root through buildRepoIndex has a snapshot and facts without origin.repo", () => {
    withRepoFixtures(
      {
        app: {
          "index.ts": "export function foo() {}\n",
          "b.ts": 'import { foo } from "./index.ts";\nfoo();\n',
        },
      },
      (dirs) => {
        const appDir = dirs.app;

        if (!appDir) throw new Error("repo fixtures missing");

        const index = buildRepoIndex([{ path: appDir }], createJavascriptPack);

        assert.equal(index.snapshots.length, 1);
        const snap = index.snapshots[0];

        assert.ok(snap);
        assert.equal(snap.name, "app");
        const maps = buildFactsMaps(index.snapshots);

        const fooCall = maps.app?.["b.ts"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo",
        );

        assert.ok(fooCall, "call foo");
        assert.equal(fooCall.origin?.file, "index.ts");
        assert.equal(fooCall.origin?.repo, undefined);
        assert.equal(JSON.stringify(fooCall.origin).includes('"repo"'), false);
      },
    );
  });

  it("call foo from @x/ui has origin.file index.ts and origin.repo ui", () => {
    withRepoFixtures(
      {
        ui: {
          "package.json": '{"name":"@x/ui"}\n',
          "index.ts": "export function foo() {}\n",
        },
        web: {
          "b.ts": 'import { foo } from "@x/ui";\nfoo();\n',
        },
      },
      (dirs) => {
        const uiDir = dirs.ui;
        const webDir = dirs.web;

        if (!uiDir || !webDir) throw new Error("repo fixtures missing");

        const index = buildRepoIndex(
          [{ path: uiDir }, { path: webDir }],
          createJavascriptPack,
        );

        const maps = buildFactsMaps(index.snapshots);

        const fooDecl = maps.ui?.["index.ts"]?.facts.find(
          (f) =>
            f.role === "decl" && f.name === "foo" && f.declKind === "function",
        );

        const fooCall = maps.web?.["b.ts"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo",
        );

        assert.ok(fooDecl, "decl foo in ui");
        assert.ok(fooCall, "call foo in web");

        assert.deepEqual(fooCall.origin, {
          file: "index.ts",
          repo: "ui",
          symbol: fooDecl.symbol,
        });

        assert.equal(
          JSON.stringify(fooCall.origin).includes('"repo":null'),
          false,
        );
      },
    );
  });

  it("stable index.ts in ui is not parsed when only b.ts in web changes", () => {
    withRepoFixtures(
      {
        ui: {
          "package.json": '{"name":"@x/ui"}\n',
          "index.ts": "export function foo() {}\n",
        },
        web: {
          "b.ts": 'import { foo } from "@x/ui";\nfoo();\n',
        },
      },
      (dirs) => {
        const uiDir = dirs.ui;
        const webDir = dirs.web;

        if (!uiDir || !webDir) throw new Error("repo fixtures missing");

        const roots = [
          { path: uiDir, name: "ui" },
          { path: webDir, name: "web" },
        ];

        const first = buildRepoIndex(roots, createJavascriptPack);

        const preparsed = Object.fromEntries(
          Object.entries(first.parsed).map(([name, parsed]) => [
            name,
            preparsedOf(parsed),
          ]),
        );

        const maps = buildFactsMaps(first.snapshots, { preparsed });

        const dbPath = path.join(
          uiDir,
          "..",
          "index.sqlite",
        );

        const db = openIndex(dbPath);

        try {
          for (const snap of first.snapshots) {
            writeRepo(
              db,
              snap.name,
              {
                fileMap: snap.fileMap,
                syntax: Object.fromEntries(snap.context?.parsed ?? []),
                factsMap: maps[snap.name] ?? {},
                gitMap: {
                  commits: {},
                  blame: {},
                  decl_lines: {},
                  sha_points: {},
                },
                issueMap: { issues: {}, commit_issue: {} },
                chunkMap: { chunks: [] },
              },
              {
                root: snap.path,
                at: "t",
                ...(snap.pkg ? { pkg: snap.pkg } : {}),
              },
            );
          }
        }

        finally {
          db.close();
        }

        fs.writeFileSync(
          path.join(webDir, "b.ts"),
          'import { foo } from "@x/ui";\nfoo();\nfoo();\n',
        );

        let parseTotal = -1;

        const second = buildRepoIndex(
          roots,
          createJavascriptPack,
          (_done, total) => {
            parseTotal = total;
          },
          { dbPath },
        );

        assert.equal(second.parsed.ui?.has("index.ts"), false);
        assert.equal(second.parsed.web?.has("b.ts"), true);
        assert.equal(parseTotal, 1);

        const preparsedNext = Object.fromEntries(
          Object.entries(second.parsed).map(([name, parsed]) => [
            name,
            preparsedOf(parsed),
          ]),
        );

        const read = openIndex(dbPath);
        let next: ReturnType<typeof buildFactsMaps>;

        try {
          const seedFacts = Object.fromEntries(
            second.snapshots.map((snapshot) => [
              snapshot.name,
              readFactsMap(
                read,
                snapshot.name,
                {
                  skipFiles: [...preparsedNext[snapshot.name]!.keys()],
                },
              ),
            ]),
          );

          next = buildFactsMaps(second.snapshots, {
            preparsed: preparsedNext,
            seedFacts,
          });
        }

        finally {
          read.close();
        }

        const fooCall = next.web?.["b.ts"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo",
        );

        assert.equal(fooCall?.origin?.file, "index.ts");
        assert.equal(fooCall?.origin?.repo, "ui");
      },
    );
  });

  it("call foo from react has no origin", () => {
    withRepoFixtures(
      {
        ui: {
          "package.json": '{"name":"@x/ui"}\n',
          "index.ts": "export function foo() {}\n",
        },
        web: {
          "b.ts": 'import { foo } from "react";\nfoo();\n',
        },
      },
      (dirs) => {
        const uiDir = dirs.ui;
        const webDir = dirs.web;

        if (!uiDir || !webDir) throw new Error("repo fixtures missing");

        const index = buildRepoIndex(
          [{ path: uiDir }, { path: webDir }],
          createJavascriptPack,
        );

        const maps = buildFactsMaps(index.snapshots);

        const fooCall = maps.web?.["b.ts"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo",
        );

        assert.ok(fooCall, "call foo in web");
        assert.equal(fooCall.origin, undefined);
        assert.equal(JSON.stringify(fooCall).includes('"repo":null'), false);
      },
    );
  });

  it("bare call outside the snapshot gets one package card and find does not", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-lib-"));

    try {
      fs.mkdirSync(
        path.join(
          root,
          "node_modules",
          "left",
        ),
        { recursive: true },
      );

      fs.writeFileSync(
        path.join(
          root,
          "node_modules",
          "left",
          "package.json",
        ),
        '{"name":"left","types":"index.d.ts"}\n',
      );

      fs.writeFileSync(
        path.join(
          root,
          "node_modules",
          "left",
          "index.d.ts",
        ),
        "export function foo(n: number): number;\n",
      );

      fs.writeFileSync(
        path.join(root, "a.js"),
        'import { foo } from "left";\nfoo();\nfoo();\nconst items = [1];\nitems.find((x) => x);\n',
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const calls = facts.filter((f) => f.role === "call" && f.name === "foo");

      assert.equal(calls.length, 2);

      for (const call of calls) {
        assert.equal(call.origin?.file, undefined);
        assert.deepEqual(call.lib, { pkg: "left", name: "foo", i: 1 });
        assert.equal("signature" in call, false);
      }

      assert.deepEqual(libCards(factsMap), [
        { pkg: "left", name: "foo", symbol: "index.d.ts/foo()." },
        {
          pkg: "left",
          name: "foo",
          signature: "export function foo(n: number): number",
          symbol: "index.d.ts/foo().",
        },
      ]);

      const find = facts.find((f) => f.role === "call" && f.name === "find");

      assert.ok(find, "call find");
      assert.equal(find.lib, undefined);
      assert.equal(fileMap["a.js"]?.out.length ?? 0, 0);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("member call outside the snapshot gets a package card and find does not", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-lib-ns-"));

    try {
      fs.mkdirSync(
        path.join(
          root,
          "node_modules",
          "left",
        ),
        { recursive: true },
      );

      fs.writeFileSync(
        path.join(
          root,
          "node_modules",
          "left",
          "package.json",
        ),
        '{"name":"left","types":"index.d.ts"}\n',
      );

      fs.writeFileSync(
        path.join(
          root,
          "node_modules",
          "left",
          "index.d.ts",
        ),
        "export namespace ns {\n  export function foo(n: number): number;\n}\n",
      );

      fs.writeFileSync(
        path.join(root, "a.js"),
        'import { ns } from "left";\nns.foo();\nconst items = [1];\nitems.find((x) => x);\n',
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["a.js"]?.facts ?? [];

      const call = facts.find((f) => f.role === "call" && f.name === "foo");

      assert.ok(call, "call foo");
      assert.equal(call.object, "ns");
      assert.equal(call.origin?.file, undefined);
      assert.deepEqual(call.lib, { pkg: "left", name: "foo", i: 1 });
      assert.equal("signature" in call, false);

      const receiver = facts.find((f) => f.role === "ref" && f.name === "ns");

      assert.ok(receiver);
      assert.deepEqual(receiver.lib, { pkg: "left", name: "ns", i: 0 });

      assert.deepEqual(libCards(factsMap), [
        { pkg: "left", name: "ns", symbol: "index.d.ts/ns/" },
        {
          pkg: "left",
          name: "foo",
          signature: "export function foo(n: number): number",
          symbol: "index.d.ts/ns/foo().",
        },
      ]);

      const find = facts.find((f) => f.role === "call" && f.name === "find");

      assert.ok(find, "call find");
      assert.equal(find.lib, undefined);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps anonymous and named object type fields in their exact contracts", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-anon-field-"));

    const source =
      "export function apply(p?: { x: string }[]) {\n  const row = p?.[0];\n  return row?.x;\n}\nexport type Foo = { x: number };\n";

    try {
      fs.writeFileSync(path.join(root, "a.ts"), source);

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["a.ts"]?.facts ?? [];

      const fieldDecls = facts.filter(
        (f) => f.role === "decl" && f.name === "x" && f.declKind === "variable",
      );

      assert.equal(fieldDecls.length, 2);

      const inline = fieldDecls.find(
        (fact) => fact.span_start === source.indexOf("x: string"),
      );

      const named = fieldDecls.find(
        (fact) => fact.span_start === source.indexOf("x: number"),
      );

      assert.ok(inline && named);
      assert.notEqual(inline.parent, named.parent);
      assert.equal(named.symbol, "a.ts/Foo//x/variable");

      const owner = facts.find((fact) => fact.symbol === inline.parent);

      assert.equal(owner?.declKind, "type");
      assert.equal(owner?.span_start, source.indexOf("{ x: string }"));

      const reference = facts.find(
        (fact) => fact.role === "ref" && fact.name === "x",
      );

      assert.deepEqual(reference?.origin, {
        file: "a.ts",
        symbol: inline.symbol,
      });

      assert.equal(reference?.originResolution?.target, "contract");
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("overload calls keep the signature the checker picked", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-lib-over-"));

    try {
      fs.mkdirSync(
        path.join(
          root,
          "node_modules",
          "left",
        ),
        { recursive: true },
      );

      fs.writeFileSync(
        path.join(
          root,
          "node_modules",
          "left",
          "package.json",
        ),
        '{"name":"left","types":"index.d.ts"}\n',
      );

      fs.writeFileSync(
        path.join(
          root,
          "node_modules",
          "left",
          "index.d.ts",
        ),
        "export function foo(n: number): number;\nexport function foo(s: string): string;\n",
      );

      fs.writeFileSync(
        path.join(root, "a.js"),
        'import { foo } from "left";\nfoo(1);\nfoo("a");\n',
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const calls = (factsMap["a.js"]?.facts ?? []).filter(
        (f) => f.role === "call" && f.name === "foo",
      );

      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0]?.lib, { pkg: "left", name: "foo", i: 1 });
      assert.deepEqual(calls[1]?.lib, { pkg: "left", name: "foo", i: 2 });

      assert.deepEqual(libCards(factsMap), [
        { pkg: "left", name: "foo", symbol: "index.d.ts/foo()." },
        {
          pkg: "left",
          name: "foo",
          signature: "export function foo(n: number): number",
          symbol: "index.d.ts/foo().",
        },
        {
          pkg: "left",
          name: "foo",
          signature: "export function foo(s: string): string",
          symbol: "index.d.ts/foo().",
        },
      ]);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("cross-repository TSC origins", () => {
  for (const extension of ["js", "ts"]) {
    for (const source of [
      `nodejs/src/code-index/git/build-git.${extension}`,
      "nodejs/src/code-index/git/build-git",
      "nodejs/src/code-index/git",
    ]) {
      it(`resolves collectZZZZZ().fzz() through ${source}`, () => {
        withRepoFixtures(
          {
            nodejs: {
              "package.json": '{"name":"nodejs"}',
              [`src/code-index/git/index.${extension}`]: `export * from "./build-git.${extension}";`,
              [`src/code-index/git/build-git.${extension}`]: [
                "export function collectZZZZZ() {",
                "  const fzz = () => {};",
                "  return { fzz };",
                "}",
              ].join("\n"),
            },
            app: {
              "src/App.tsx": `import { collectZZZZZ } from "${source}";\ncollectZZZZZ().fzz();`,
            },
          },
          (dirs) => {
            const index = buildRepoIndex(
              [{ path: dirs.nodejs! }, { path: dirs.app! }],
              createJavascriptPack,
            );

            const maps = buildFactsMaps(index.snapshots);
            const target = `src/code-index/git/build-git.${extension}`;

            for (const name of ["collectZZZZZ", "fzz"]) {
              const decl = maps.nodejs?.[target]?.facts.find(
                (fact) => fact.role === "decl" && fact.name === name,
              );

              const call = maps.app?.["src/App.tsx"]?.facts.find(
                (fact) => fact.role === "call" && fact.name === name,
              );

              assert.ok(decl, `${name} declaration`);
              assert.ok(call, `${name} call`);

              assert.deepEqual(call.origin, {
                file: target,
                symbol: decl.symbol,
                repo: "nodejs",
              });

              assert.equal(call.lib, undefined);
            }
          },
        );
      });
    }
  }

  for (const preserveSymlinks of [false, true]) {
    it(`keeps project aliases and repository identity (preserveSymlinks=${preserveSymlinks})`, () => {
      withRepoFixtures(
        {
          library: {
            "package.json": '{"name":"@x/tools","exports":"./src/App.tsx"}',
            "src/App.tsx":
              "export function make() { const fzz = () => {}; return { fzz }; }",
          },
          app: {
            "aaa.ts": "export const outsideConfiguredProject = 1;",
            "tsconfig.json": JSON.stringify({
              extends: "./tsconfig.paths.json",
              compilerOptions: {
                module: "esnext",
                moduleResolution: "bundler",
                jsx: "preserve",
                preserveSymlinks,
              },
              include: ["src"],
            }),
            "tsconfig.paths.json":
              '{\n// existing aliases\n"compilerOptions":{"baseUrl":".","paths":{"@local/*":["src/local/*"]}}\n}',
            "src/local/index.ts":
              "export function localMake() { return { local() {} }; }",
            "src/App.tsx": [
              'import { make } from "@x/tools";',
              'import { localMake } from "@local/index";',
              "make().fzz();",
              "localMake().local();",
              "make().missing();",
              "export function fzz() {}",
            ].join("\n"),
          },
        },
        (dirs) => {
          const index = buildRepoIndex(
            [{ path: dirs.library!, name: "backend" }, { path: dirs.app! }],
            createJavascriptPack,
          );

          const maps = buildFactsMaps(index.snapshots);
          const facts = maps.app!["src/App.tsx"]!.facts;

          const foreign = maps.backend!["src/App.tsx"]!.facts.find(
            (fact) => fact.role === "decl" && fact.name === "fzz",
          )!;

          const fzz = facts.find(
            (fact) => fact.role === "call" && fact.name === "fzz",
          )!;

          assert.deepEqual(fzz.origin, {
            repo: "backend",
            file: "src/App.tsx",
            symbol: foreign.symbol,
          });

          assert.equal(fzz.likely, "imported");

          const local = facts.find(
            (fact) => fact.role === "call" && fact.name === "local",
          )!;

          assert.equal(local.origin?.file, "src/local/index.ts");
          assert.ok(local.origin?.symbol);
          assert.equal(local.origin?.repo, undefined);

          assert.equal(
            facts.find(
              (fact) => fact.role === "call" && fact.name === "missing",
            )?.origin,
            undefined,
          );
        },
      );
    });
  }

  it("maps foreign resolved signatures when symbol lookup has no answer", (t) => {
    t.mock.method(
      Checker.prototype,
      "getSymbolAtPosition",
      () => undefined,
    );

    withRepoFixtures(
      {
        lib: { "index.ts": "export function make() { return { fzz() {} }; }" },
        app: { "index.ts": 'import { make } from "lib/index";\nmake().fzz();' },
      },
      (dirs) => {
        const index = buildRepoIndex(
          [{ path: dirs.lib! }, { path: dirs.app! }],
          createJavascriptPack,
        );

        const maps = buildFactsMaps(index.snapshots);

        const decl = maps.lib!["index.ts"]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "fzz",
        )!;

        const call = maps.app!["index.ts"]!.facts.find(
          (fact) => fact.role === "call" && fact.name === "fzz",
        )!;

        assert.deepEqual(call.origin, {
          repo: "lib",
          file: "index.ts",
          symbol: decl.symbol,
        });
      },
    );
  });
});
