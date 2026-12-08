import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/index.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap, type Fact } from "../../../index.ts";
import { graphFromMaps, indexFromMaps } from "../../../../../mcp-graph/load.ts";
import { contextCard } from "../../../../../mcp-graph/facts-query/card/context/index.ts";
import {
  openIndex,
  sqlFactsByOrigin,
  writeRepo,
} from "../../../../../sqlite/store.ts";

function factAt(facts: Fact[], role: Fact["role"], name: string, line: number) {
  const fact = facts.find(
    (candidate) =>
      candidate.role === role &&
      candidate.name === name &&
      candidate.line === line,
  );

  assert.ok(fact, `${role} ${name}:${line}`);

  return fact;
}

for (const extension of ["js", "cjs"]) {
  it(`keeps CommonJS values separate from receivers, writes and unstable exports (${extension})`, () => {
    withFixture(
      {
        [`direct.${extension}`]: `function target() {}
module.exports = target;
module.exports();
const bound = module.exports;
bound();
const receiver = module;
receiver.exports();`,
        [`named.${extension}`]: `function target() {}
exports.run = target;
exports.run();
const bound = exports.run;
bound();`,
        [`detached.${extension}`]: `function target() {}
module.exports = target;
exports.run = target;
exports.run();
module.exports.run();
exports();`,
        [`unstable.${extension}`]: `function first() {}
const second = () => {};
module.exports = first;
module.exports();
module.exports = second;
module.exports();`,
        [`conditional.${extension}`]: `function target() {}
if (enabled) module.exports = target;
module.exports();`,
        [`shadowed.${extension}`]: `function target() {}
function assign(module, exports) {
  module.exports = target;
  exports.run = target;
  return [module, exports];
}
assign({}, {});`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap);
        const directId = `direct.${extension}`;
        const direct = factsMap[directId]!.facts;

        const target = factAt(
          direct,
          "decl",
          "target",
          1,
        );

        for (const name of ["module", "exports"]) {
          const write = factAt(
            direct,
            "ref",
            name,
            2,
          );

          assert.equal(write.origin, undefined);
          assert.equal(write.binding, undefined);
        }

        assert.equal(
          factAt(
            direct,
            "ref",
            "target",
            2,
          ).origin?.symbol,
          target.symbol,
        );

        assert.equal(
          factAt(
            direct,
            "call",
            "exports",
            3,
          ).origin?.symbol,
          target.symbol,
        );

        assert.equal(
          factAt(
            direct,
            "call",
            "exports",
            7,
          ).origin?.symbol,
          target.symbol,
        );

        const bound = factAt(
          direct,
          "call",
          "bound",
          5,
        );

        assert.equal(bound.binding?.symbol, `${directId}///bound/variable`);
        assert.equal(bound.originResolution?.target, "binding");

        const named = factsMap[`named.${extension}`]!.facts;

        const namedTarget = factAt(
          named,
          "decl",
          "target",
          1,
        );

        assert.equal(
          factAt(
            named,
            "ref",
            "exports",
            2,
          ).origin,
          undefined,
        );

        assert.equal(
          factAt(
            named,
            "ref",
            "run",
            2,
          ).origin,
          undefined,
        );

        assert.equal(
          factAt(
            named,
            "call",
            "run",
            3,
          ).origin?.symbol,
          namedTarget.symbol,
        );

        assert.equal(
          factAt(
            named,
            "ref",
            "run",
            4,
          ).origin?.symbol,
          namedTarget.symbol,
        );

        assert.ok(
          factAt(
            named,
            "call",
            "bound",
            5,
          ).binding,
        );

        const detached = factsMap[`detached.${extension}`]!.facts;

        const detachedTarget = factAt(
          detached,
          "decl",
          "target",
          1,
        );

        assert.equal(
          factAt(
            detached,
            "call",
            "run",
            4,
          ).origin?.symbol,
          detachedTarget.symbol,
        );

        for (const [name, line] of [
          ["run", 5],
          ["exports", 6],
        ] as const) {
          const call = factAt(
            detached,
            "call",
            name,
            line,
          );

          assert.equal(call.origin, undefined);
          assert.equal(call.binding, undefined);
        }

        const unstable = factsMap[`unstable.${extension}`]!.facts;

        for (const line of [4, 6]) {
          const call = factAt(
            unstable,
            "call",
            "exports",
            line,
          );

          assert.equal(call.origin, undefined);
          assert.equal(call.binding, undefined);
        }

        const conditional = factsMap[`conditional.${extension}`]!.facts;

        const conditionalTarget = factAt(
          conditional,
          "decl",
          "target",
          1,
        );

        assert.equal(
          factAt(
            conditional,
            "call",
            "exports",
            3,
          ).origin?.symbol,
          conditionalTarget.symbol,
        );

        const shadowed = factsMap[`shadowed.${extension}`]!.facts;

        for (const name of ["module", "exports"]) {
          const parameter = factAt(
            shadowed,
            "decl",
            name,
            2,
          );

          assert.equal(
            factAt(
              shadowed,
              "ref",
              name,
              5,
            ).origin?.symbol,
            parameter.symbol,
          );
        }
      },
    );
  });
}

it("preserves TypeScript export-equals calls and typed local module bindings", () => {
  withFixture(
    {
      "provider.ts": "function target() {}\nexport = target;",
      "consumer.ts": 'import target = require("./provider");\ntarget();',
      "local.ts": `function target() {}
const module = { exports: target };
module.exports();`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap);

      assert.equal(
        factAt(
          facts["consumer.ts"]!.facts,
          "call",
          "target",
          2,
        ).origin?.symbol,
        "provider.ts///target/function",
      );

      assert.equal(
        factAt(
          facts["local.ts"]!.facts,
          "call",
          "exports",
          3,
        ).origin?.symbol,
        "local.ts///target/function",
      );

      assert.equal(
        factAt(
          facts["local.ts"]!.facts,
          "ref",
          "module",
          3,
        ).origin?.symbol,
        "local.ts///module/variable",
      );
    },
  );
});

it("SQL and context incoming contain the real CommonJS RHS read without receiver/write pollution", () => {
  withFixture(
    {
      "main.js":
        "function target() {}\nmodule.exports = target;\nmodule.exports();",
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const target = factAt(
        factsMap["main.js"]!.facts,
        "decl",
        "target",
        1,
      );

      const db = openIndex(path.join(root, "index.sqlite"));

      try {
        writeRepo(
          db,
          "fixture",
          {
            fileMap,
            factsMap,
            gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
            issueMap: { issues: {}, commit_issue: {} },
            chunkMap: { chunks: [] },
          },
          { root, at: new Date().toISOString() },
        );

        const references = sqlFactsByOrigin(
          db,
          "fixture",
          target.symbol,
        );

        assert.deepEqual(
          references
            .filter((row) => row.fact.role === "ref")
            .map((row) => row.fact.name),
          ["target"],
        );

        const graph = {
          ...graphFromMaps(
            fileMap,
            {},
            { root },
          ),
          sql: { db, repo: "fixture" },
        };

        const index = { ...indexFromMaps([graph], { root }), db };

        const card = contextCard(index, {
          direction: "incoming",
          file: "main.js",
          symbol: target.symbol,
        });

        assert.match(card, /incoming 2 files=1\b/);
        assert.equal((card.match(/^  \d+:\d+ read /gm) ?? []).length, 1);
        assert.match(card, /^ main\.js\n  2:18 read target\b/m);
        assert.doesNotMatch(card, /^  2:(?:1|8)\b|^\s*\d+:\d+ write\b/m);
      }

      finally {
        db.close();
      }
    },
  );
});

for (const sameTarget of [false, true]) {
  it(`uses exact CommonJS assignment consensus through local aliases (${sameTarget ? "same" : "different"} target)`, () => {
    withFixture(
      {
        "provider.js": `function first() {}
function second() {}
module.exports = first;
if (enabled) module.exports = ${sameTarget ? "first" : "second"};`,
        "consumer.js": `const invoke = require("./provider.js");
const forward = invoke;
invoke();
forward();`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);
        const consumer = facts["consumer.js"]!.facts;

        for (const name of ["invoke", "forward"]) {
          const call = consumer.find(
            (fact) => fact.role === "call" && fact.name === name,
          );

          assert.ok(call);
          assert.ok(call.binding);
          assert.equal(call.binding.file, "consumer.js");

          if (sameTarget) {
            assert.deepEqual(call.origin, {
              file: "provider.js",
              symbol: "provider.js///first/function",
            });

            assert.equal(call.originResolution?.target, "declaration");
          }

          else {
            assert.notEqual(call.origin?.file, "provider.js");
            assert.notEqual(call.originResolution?.target, "declaration");
          }
        }
      },
    );
  });
}

it("keeps a detached CommonJS export separate through long receiver aliases", () => {
  const aliases = Array.from(
    { length: 14 },
    (_, index) =>
      `const receiver${index} = ${index ? `receiver${index - 1}` : "module"};`,
  );

  withFixture(
    {
      "entry.js": `function target() {}
module.exports = target;
exports.run = target;
${aliases.join("\n")}
receiver13.exports.run();`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["entry.js"]!.facts;

      const call = facts.find(
        (fact) => fact.role === "call" && fact.name === "run",
      );

      assert.ok(call);
      assert.equal(call.origin, undefined);
      assert.equal(call.binding, undefined);
    },
  );
});

for (const extension of ["js", "ts"]) {
  for (const sameTarget of [false, true]) {
    it(`keeps the exact CommonJS consensus on ESM import declarations and bindings (${extension}, ${sameTarget ? "same" : "different"} target)`, () => {
      const file = `consumer.${extension}`;

      withFixture(
        {
          "provider.cjs": `function first() {}
function second() {}
module.exports = first;
if (enabled) module.exports = ${sameTarget ? "first" : "second"};`,
          [file]: 'import invoke from "./provider.cjs";\ninvoke();',
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const facts = buildFactsMap(fileMap)[file]!.facts;

          const binding = facts.find(
            (fact) => fact.role === "decl" && fact.importBinding,
          );

          const call = facts.find(
            (fact) => fact.role === "call" && fact.name === "invoke",
          );

          assert.ok(binding?.symbol);
          assert.ok(call);
          assert.deepEqual(call.binding, { file, symbol: binding.symbol });

          if (sameTarget) {
            const origin = {
              file: "provider.cjs",
              symbol: "provider.cjs///first/function",
            };

            assert.deepEqual(binding.origin, origin);
            assert.deepEqual(call.origin, origin);
            assert.equal(binding.originResolution?.target, "declaration");
            assert.equal(call.originResolution?.target, "declaration");
          }

          else {
            assert.equal(binding.origin, undefined);
            assert.equal(call.origin?.symbol, undefined);
            assert.notEqual(call.originResolution?.target, "declaration");
          }
        },
      );
    });
  }
}
