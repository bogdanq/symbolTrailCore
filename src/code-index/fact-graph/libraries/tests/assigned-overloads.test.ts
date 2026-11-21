/** Присваивание перегруженной функции не выбирает первую сигнатуру произвольно. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import { libCards } from "../cards.ts";
import { matchLibCard } from "../references.ts";

for (const extension of ["js", "ts"]) {
  it(`keeps one library identity without an arbitrary assigned overload (${extension})`, () => {
    withFixture(
      {
        "node_modules/outside/package.json":
          '{"name":"outside","types":"index.d.ts"}',
        "node_modules/outside/index.d.ts":
          "export function overloaded(value: number): number;\nexport function overloaded(value: string): string;",
        [`entry.${extension}`]: `import { overloaded } from "outside";
function object() {}
object.run = overloaded;
object.run = overloaded;
const reference = object.run;
object.run("text");
overloaded("text");`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);

        const calls = facts[`entry.${extension}`]?.facts.filter(
          (fact) => fact.role === "call" && fact.name === "run",
        );

        assert.equal(calls?.length, 1);
        const [call] = calls ?? [];
        assert.ok(call);
        assert.ok(call.lib);
        assert.equal(call.origin, undefined);
        assert.equal(call.targetCandidates, undefined);
        const card = matchLibCard(libCards(facts), call.lib);
        assert.equal(card?.pkg, "outside");
        assert.equal(card?.symbol, "index.d.ts/overloaded().");
        assert.equal(card?.signature, undefined);

        const direct = facts[`entry.${extension}`]?.facts.find(
          (fact) => fact.role === "call" && fact.name === "overloaded",
        );

        assert.ok(direct?.lib);

        assert.equal(
          matchLibCard(libCards(facts), direct.lib)?.signature,
          "export function overloaded(value: string): string",
        );

        const reference = facts[`entry.${extension}`]?.facts.find(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "run" &&
            fact.access === "read",
        );

        assert.ok(reference?.lib);
        assert.equal(reference.targetCandidates, undefined);

        assert.equal(
          matchLibCard(libCards(facts), reference.lib)?.signature,
          undefined,
        );
      },
    );
  });
}
