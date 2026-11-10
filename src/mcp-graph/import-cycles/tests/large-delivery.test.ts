import assert from "node:assert/strict";
import { it } from "node:test";
import { cardCache } from "../../cache/card-cache.ts";
import { indexFromMaps } from "../../load.ts";
import type { IndexRoot } from "../../types.ts";
import { completeCycles } from "./delivery.ts";

it("delivers every repository cycle edge above the JavaScript argument limit", async () => {
  const names = Array.from(
    { length: 400 },
    (_, index) => `repo${String(index).padStart(3, "0")}`,
  );

  const roots: IndexRoot[] = names.map((name) => ({
    name,
    path: `/fixture/${name}`,
    out: names.map((to) => ({ to, kind: "import", n: 1 })),
  }));

  const source = indexFromMaps([], {
    root: "/fixture",
    version: "large-repository-cycles",
    roots,
  });

  const expected = [`cycles repo ${names.length ** 2}`];

  for (const from of names) {
    for (const to of names) expected.push(`  ${from} → ${to}`);
  }

  cardCache.clear();

  const result = await completeCycles(source, { scope: "repo" });

  assert.ok(result.pages > 1);
  assert.equal(result.text, expected.join("\n"));
});
