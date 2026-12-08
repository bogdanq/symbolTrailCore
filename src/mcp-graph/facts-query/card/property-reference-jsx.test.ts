/** JSX-ключ и переданное значение имеют разные колонки. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withIndexedSource } from "./property-reference-fixture";
import { graphQuery } from "../graph";
import { contextCard } from "./context/index.ts";

const file = "entry.tsx";

const code = `type Props = { handler: () => void };
export function handler() {}
function Child(props: Props) { void props; return null; }
export function App() { return <Child handler={handler} />; }
`;

it("различает колонку JSX-ключа и переданного одноимённого значения", async () => {
  await withIndexedSource(
    file,
    code,
    async (maps, sql, factsMap) => {
      const group = factsMap[file];
      assert.ok(group);
      const facts = group.facts;

      const key = facts.find((fact) => fact.referenceKind === "property-key");

      const value = facts.find(
        (fact) =>
          fact.inFunction === "App" &&
          fact.role === "ref" &&
          fact.referenceKind == null,
      );

      assert.ok(key && value);
      assert.notEqual(key.name_start, value.name_start);
      const keyStart = key.name_start;
      const valueStart = value.name_start;
      assert.ok(keyStart != null && valueStart != null);
      const lineStart = code.lastIndexOf("\n", keyStart - 1) + 1;

      for (const source of [maps, sql]) {
        const depends = graphQuery(source, {
          file,
          symbol: "App",
          view: "depends",
        });

        const references = depends.sites.filter((site) => site.role === "ref");

        assert.equal(references.length, 1);
        assert.equal(references[0]?.referenceKind, "property-key");
        assert.equal(references[0]?.name_start, key.name_start);
        assert.deepEqual(references[0]?.origin, key.origin);

        const keyText = await contextCard(source, {
          direction: "incoming",
          file,
          symbol: "handler",
          line: 1,
        });

        const valueText = await contextCard(source, {
          direction: "incoming",
          file,
          symbol: "handler",
          line: 2,
        });

        assert.ok(keyText.includes(`4:${keyStart - lineStart + 1}`), keyText);

        assert.ok(
          valueText.includes(`4:${valueStart - lineStart + 1}`),
          valueText,
        );

        assert.match(keyText, /key/);
        assert.match(valueText, /read/);
      }
    },
  );
});
