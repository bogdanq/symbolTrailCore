import assert from "node:assert/strict";
import path from "node:path";
import {
  countStoredFiles,
  openIndexRead,
  readFactsMap,
} from "../../src/sqlite/store.ts";
import type { BudgetInput } from "./types.ts";

export function assertStored(input: BudgetInput): void {
  const { scenario } = input;

  const db = openIndexRead(
    path.join(input.directory, ".SymbolTrail/db/budget/index.sqlite"),
  );

  try {
    assert.equal(countStoredFiles(db), input.expectedFiles);

    for (const [index, root] of input.roots.entries()) {
      const facts = readFactsMap(db, root.name);

      if (index === 0 && scenario.emptyFirst) {
        assert.equal(Object.keys(facts).length, 0);

        continue;
      }

      assert.equal(Object.keys(facts).length, input.filesPerRoot);

      for (const [fileId, group] of Object.entries(facts)) {
        const declaration = group.facts.find(
          (fact) => fact.role === "decl" && fact.name === "execute",
        );

        const call = group.facts.find(
          (fact) => fact.role === "call" && fact.name === "execute",
        );

        assert.ok(declaration?.symbol);
        assert.equal(call?.origin?.symbol, declaration.symbol);
        assert.equal(call?.origin?.file, fileId);
        assert.equal(call?.origin?.repo, undefined);
        assert.equal(call?.originResolution?.source, "typescript");
      }
    }
  }

  finally {
    db.close();
  }
}
