import assert from "node:assert/strict";
import path from "node:path";
import {
  countStoredFiles,
  openIndexRead,
  readFactsMap,
} from "../../src/sqlite/store.ts";
import type { StageInput } from "./fixture.ts";
import type { StageObservation } from "./observers.ts";

export function assertProfiles(
  input: StageInput,
  state: StageObservation,
): void {
  assert.equal(state.resolvers, 2);
  assert.equal(state.pipelineProfile.jobs, 2);
  assert.equal(state.pipelineProfile.roots, 2);
  assert.equal(state.pipelineProfile.files, 2);
  assert.equal(state.pipelineProfile.blame, true);
  let measuredMs = 0;

  for (const key of [
    "prepareMs",
    "parseMs",
    "gitMs",
    "resolveMs",
    "publishMs",
    "catalogMs",
  ]) {
    const duration = state.pipelineProfile[key];
    assert.ok(typeof duration === "number" && duration >= 0, key);
    measuredMs += duration;
  }

  assert.ok(typeof state.pipelineProfile.totalMs === "number");
  assert.ok(Math.abs(measuredMs - state.pipelineProfile.totalMs) < 0.001);

  assert.equal(
    input
      .readTrace()
      .filter((row) => row.event === "start" && row.argv?.includes("blame"))
      .length,
    2,
    "publication must not start more blame commands",
  );
}

export function assertStored(input: StageInput): void {
  const db = openIndexRead(
    path.join(input.directory, ".SymbolTrail/db/stages/index.sqlite"),
  );

  try {
    assert.equal(countStoredFiles(db), 2);

    const runCall = readFactsMap(db, "app")["index.ts"]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "run",
    );

    assert.equal(runCall?.origin?.repo, "lib");
    assert.equal(runCall?.origin?.file, "index.ts");
    assert.ok(runCall?.origin?.symbol);
  }

  finally {
    db.close();
  }
}
