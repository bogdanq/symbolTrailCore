/** Полная и resolution-only запись различают смыслы одного токена. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildFactsMap } from "../code-index/fact-graph";
import { ResolutionMismatchError } from "./errors";
import {
  openIndex,
  openIndexRead,
  readFactsMap,
  sqlFactsByOrigin,
  sqlFactsOfFile,
  writeRepo,
  type RepoMaps,
} from "./store";
import {
  FILE,
  META,
  PROPERTY,
  factsAtOneToken,
  mapsFor,
} from "./property-key-fixture";

function invalidResolution(
  updated: RepoMaps,
  change: "kind" | "range" | "count",
): RepoMaps {
  const invalid = structuredClone(updated);
  const facts = invalid.factsMap[FILE]?.facts;
  assert.ok(facts);
  const property = facts[1];
  const value = facts[2];
  assert.ok(property && value);

  if (change === "kind") {
    facts[1] = value;
    facts[2] = property;
  }

  else if (change === "count") {
    facts.pop();
  }

  else {
    property.name_start = 40;
    property.name_end = 47;
  }

  return invalid;
}

function assertResolutionMismatch(error: unknown): boolean {
  assert.ok(error instanceof ResolutionMismatchError);
  assert.match(error.message, /resolution-only (identity|facts) changed/);

  return true;
}

it("сохраняет decl и две разновидности ref одного диапазона после перезапуска", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "property-facts-"));
  const database = path.join(directory, "index.sqlite");
  let db = openIndex(database);

  t.after(() => {
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const facts = factsAtOneToken();
  const maps = mapsFor(facts);

  writeRepo(
    db,
    "app",
    maps,
    META,
  );

  db.close();
  db = openIndexRead(database);
  const restored = readFactsMap(db, "app");

  assert.deepEqual(restored, maps.factsMap);
  assert.deepEqual(sqlFactsOfFile({ db, repo: "app" }, FILE), facts);

  assert.deepEqual(
    sqlFactsByOrigin(
      db,
      "app",
      PROPERTY,
    ).map((row) => row.fact),
    [facts[1]],
  );

  const seeded = buildFactsMap(maps.fileMap, {
    seedFacts: restored,
    extractOnly: new Set(),
    deferTypes: true,
  });

  assert.deepEqual(seeded, maps.factsMap);
  assert.notEqual(seeded[FILE]?.facts[1], restored[FILE]?.facts[1]);

  assert.notEqual(
    seeded[FILE]?.facts[1]?.originResolution,
    restored[FILE]?.facts[1]?.originResolution,
  );
});

it("обновляет разрешение раздельно и отвергает перестановку смыслов или диапазонов", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const maps = mapsFor(factsAtOneToken());

  writeRepo(
    db,
    "app",
    maps,
    META,
  );

  const identities = db.prepare("SELECT id FROM fact_data ORDER BY id").all();
  const updated = structuredClone(maps);

  const refs = updated.factsMap[FILE]?.facts.filter(
    (fact) => fact.role === "ref",
  );

  assert.ok(refs);

  for (const fact of refs) {
    assert.ok(fact.origin);
    fact.origin.repo = "contracts";
  }

  const plan = {
    files: [],
    resolve: [FILE],
    edges: [],
    exports: [],
    blame: [],
  };

  writeRepo(
    db,
    "app",
    updated,
    META,
    plan,
  );

  assert.deepEqual(readFactsMap(db, "app"), updated.factsMap);

  assert.deepEqual(
    db.prepare("SELECT id FROM fact_data ORDER BY id").all(),
    identities,
  );

  for (const change of ["kind", "range", "count"] as const) {
    const invalid = invalidResolution(updated, change);

    assert.throws(
      () =>
        writeRepo(
          db,
          "app",
          invalid,
          META,
          plan,
        ),
      assertResolutionMismatch,
    );

    assert.deepEqual(readFactsMap(db, "app"), updated.factsMap);
  }
});
