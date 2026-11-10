/** Ключ и значение shorthand сохраняют разные адресуемые места. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withIndexedSource } from "./property-reference-fixture";
import type { Fact } from "../../../code-index/fact-graph";
import type { FactSite, QuerySource } from "../../types";
import { graphQuery } from "../graph";
import { callersCard } from "./callers";

function referenceRange(
  site: Pick<FactSite, "name_start" | "name_end" | "referenceKind">,
): string {
  return JSON.stringify([site.name_start, site.name_end, site.referenceKind]);
}

async function assertCallerColumns(
  source: QuerySource,
  file: string,
  code: string,
  keys: Fact[],
): Promise<void> {
  for (const [line, label] of [
    [1, "key"],
    [2, "read"],
  ] as const) {
    const text = await callersCard(source, {
      file,
      symbol: "handler",
      line,
    });

    assert.match(text, /callers 2 · 1 files/);
    assert.match(text, new RegExp(`^${label} 2$`, "m"));

    for (const fact of keys) {
      const start = fact.name_start;
      assert.ok(start != null);
      const lineStart = code.lastIndexOf("\n", start - 1) + 1;

      assert.ok(text.includes(`4:${start - lineStart + 1}`), text);
    }
  }
}

it("сохраняет два ключа и два значения shorthand на одной строке в maps и SQL", async () => {
  const file = "entry.ts";

  const code = `type Options = { handler: () => void };
export function handler() {}
export function consume(options: Options) { void options; }
export function run() { consume({ handler }); consume({ handler }); }
`;

  await withIndexedSource(
    file,
    code,
    async (maps, sql, factsMap) => {
      const group = factsMap[file];
      assert.ok(group);
      const facts = group.facts;

      const keys = facts.filter(
        (fact) =>
          fact.inFunction === "run" && fact.referenceKind === "property-key",
      );

      const values = facts.filter(
        (fact) =>
          fact.inFunction === "run" &&
          fact.role === "ref" &&
          fact.name === "handler" &&
          fact.referenceKind == null,
      );

      assert.equal(keys.length, 2);
      assert.equal(values.length, 2);

      for (const source of [maps, sql]) {
        const depends = graphQuery(source, {
          file,
          symbol: "run",
          view: "depends",
          limit: 100,
        });

        const refs = depends.sites.filter((site) => site.role === "ref");

        assert.equal(refs.length, 4);

        assert.deepEqual(
          refs.map(referenceRange).sort(),
          [...keys, ...values].map(referenceRange).sort(),
        );

        await assertCallerColumns(
          source,
          file,
          code,
          keys,
        );
      }
    },
  );
});
