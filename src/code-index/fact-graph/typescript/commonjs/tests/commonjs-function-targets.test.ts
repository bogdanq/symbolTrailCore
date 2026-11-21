import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  for (const expression of [
    "function exported() { return 1; }",
    "function () { return 1; }",
    "() => 1",
  ]) {
    it(`resolves the exported function expression behind require (${extension}: ${expression})`, () => {
      const exported =
        extension === "js"
          ? `module.exports = ${expression};`
          : `export = ${expression};`;

      const imported =
        extension === "js"
          ? 'const invoke = require("./provider");'
          : 'import invoke = require("./provider");';

      withFixture(
        {
          [`provider.${extension}`]: exported,
          [`consumer.${extension}`]: `${imported}\ninvoke();`,
          "tsconfig.json": JSON.stringify({
            compilerOptions: {
              allowJs: true,
              noLib: true,
              types: [],
              module: "Preserve",
            },
          }),
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const facts = buildFactsMap(fileMap);

          const provider = facts[`provider.${extension}`]!.facts.find(
            (fact) => fact.role === "decl" && fact.declKind === "function",
          );

          const call = facts[`consumer.${extension}`]!.facts.find(
            (fact) => fact.role === "call" && fact.name === "invoke",
          );

          assert.ok(provider?.symbol);

          assert.deepEqual(call?.origin, {
            file: `provider.${extension}`,
            symbol: provider.symbol,
          });

          assert.equal(call?.originResolution?.target, "declaration");
        },
      );
    });
  }
}

for (const conditional of [false, true]) {
  it(`does not pick the first function from overwritten module exports (${conditional ? "conditional" : "unconditional"})`, () => {
    withFixture(
      {
        "provider.js": `module.exports = function first() {};
${conditional ? "if (flag) " : ""}module.exports = function second() {};`,
        "consumer.js": 'const invoke = require("./provider"); invoke();',
        "tsconfig.json": JSON.stringify({
          compilerOptions: {
            allowJs: true,
            noLib: true,
            types: [],
            module: "Preserve",
          },
        }),
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);

        const call = facts["consumer.js"]!.facts.find(
          (fact) => fact.role === "call" && fact.name === "invoke",
        );

        assert.ok(call);
        assert.notEqual(call.origin?.file, "provider.js");
      },
    );
  });
}

it("resolves callable namespace values without pointing an assignment slot to its function value", () => {
  withFixture(
    {
      "provider.js": "exports.create = function create() {};",
      "consumer.js": `const namespace = require("./provider");
let selected;
selected = namespace.create;
const local = {};
local.run = function run() {};
selected = local.run;`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap);

      const provider = facts["provider.js"]!.facts.find(
        (fact) => fact.role === "decl" && fact.declKind === "function",
      );

      const consumer = facts["consumer.js"]!.facts;

      const read = consumer.find(
        (fact) =>
          fact.role === "ref" &&
          fact.name === "create" &&
          fact.object === "namespace",
      );

      assert.ok(provider?.symbol);

      assert.deepEqual(read?.origin, {
        file: "provider.js",
        symbol: provider.symbol,
      });

      const declaration = consumer.find(
        (fact) => fact.role === "decl" && fact.name === "run",
      );

      const slot = consumer.find(
        (fact) =>
          fact.role === "ref" && fact.name === "run" && fact.access === "write",
      );

      const value = consumer.find(
        (fact) =>
          fact.role === "ref" && fact.name === "run" && fact.access === "read",
      );

      assert.ok(declaration?.symbol);
      assert.ok(slot);
      assert.notEqual(slot.origin?.symbol, declaration.symbol);

      assert.deepEqual(value?.origin, {
        file: "consumer.js",
        symbol: declaration.symbol,
      });
    },
  );
});

for (const extension of ["js", "cjs"]) {
  for (const member of [".create", '["create"]']) {
    it(`matches the exact CommonJS namespace function despite duplicate names (${extension}, ${member})`, () => {
      const expression = "function duplicate() { return 1; }";

      const providerCode = `function duplicate() { return 0; }
exports${member} = ${expression};
exports.other = function duplicate() { return 2; };`;

      withFixture(
        {
          [`provider.${extension}`]: providerCode,
          [`consumer.${extension}`]: `const namespace = require("./provider.${extension}");
const selected = namespace.create;
namespace.create();`,
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const facts = buildFactsMap(fileMap);

          const declaration = facts[`provider.${extension}`]!.facts.find(
            (fact) =>
              fact.role === "decl" &&
              fact.declKind === "function" &&
              fact.span_start === providerCode.indexOf(expression),
          );

          const uses = facts[`consumer.${extension}`]!.facts.filter(
            (fact) =>
              fact.name === "create" &&
              fact.object === "namespace" &&
              (fact.role === "call" || fact.role === "ref"),
          );

          assert.ok(declaration?.symbol);
          assert.equal(uses.length, 2);

          for (const fact of uses) {
            assert.deepEqual(fact.origin, {
              file: `provider.${extension}`,
              symbol: declaration.symbol,
            });

            assert.equal(fact.originResolution?.target, "declaration");
          }
        },
      );
    });
  }
}

it("retains one exact function across repeated CommonJS assignments", () => {
  withFixture(
    {
      "provider.js": `function target() {}
module.exports = target;
if (flag) module.exports = target;`,
      "consumer.js": 'const invoke = require("./provider"); invoke();',
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap);

      const call = facts["consumer.js"]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "invoke",
      );

      assert.deepEqual(call?.origin, {
        file: "provider.js",
        symbol: "provider.js///target/function",
      });

      assert.equal(call?.originResolution?.target, "declaration");
    },
  );
});

it("does not restore an overwritten initializer through a CommonJS assignment", () => {
  withFixture(
    {
      "entry.js": `function replacement() {}
let target = () => 1;
target = replacement;
exports.run = target;
exports.run();`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["entry.js"]!.facts;

      const original = facts.find(
        (fact) => fact.role === "decl" && fact.name === "target",
      );

      const call = facts.find(
        (fact) => fact.role === "call" && fact.name === "run",
      );

      assert.ok(original?.symbol);
      assert.ok(call);
      assert.notEqual(call.origin?.symbol, original.symbol);
    },
  );
});

it("does not replace a saved property value with a later assignment", () => {
  withFixture(
    {
      "entry.js": `function loader() {}
const saved = loader.u;
loader.u = function wrap() { return saved(); };`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["entry.js"]!.facts;

      const read = facts.find(
        (fact) =>
          fact.role === "ref" && fact.name === "u" && fact.access === "read",
      );

      assert.ok(read);
      assert.equal(read.origin, undefined);
    },
  );
});

it("keeps a property target read by a deferred function after initialization", () => {
  withFixture(
    {
      "entry.js": `function loader() {}
function read() { return loader.u; }
loader.u = function wrap() {};
read();`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["entry.js"]!.facts;

      const read = facts.find(
        (fact) =>
          fact.role === "ref" && fact.name === "u" && fact.access === "read",
      );

      assert.deepEqual(read?.origin, {
        file: "entry.js",
        symbol: "entry.js///wrap/function",
      });
    },
  );
});
