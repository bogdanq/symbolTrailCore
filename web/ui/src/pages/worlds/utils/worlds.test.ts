import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorldCatalogRow } from "@/api/worlds/types";
import { catalogCard } from "./worlds.ts";

describe("catalogCard", () => {
  it("keeps an error row with no size", () => {
    const row: WorldCatalogRow = {
      name: "broken",
      dbPath: "db/broken",
      bytes: null,
      at: "2024-01-02T00:00:00.000Z",
      repoCount: null,
      fileCount: null,
      error: { code: "schemaMismatch", message: "схема чужая" },
    };

    const card = catalogCard(row);

    assert.equal(card.name, "broken");
    assert.equal(card.sizeLabel, "—");
    assert.equal(card.error, "схема чужая");
  });
});
