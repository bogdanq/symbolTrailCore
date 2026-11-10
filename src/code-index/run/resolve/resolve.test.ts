import { it } from "node:test";
import { prototypeOrigins } from "./tests/resolve-prototype-origins.ts";
import { ambientIsolation } from "./tests/resolve-ambient-isolation.ts";
import { scriptGlobals } from "./tests/resolve-script-globals.ts";
import { cyclicOrigins } from "./tests/resolve-cyclic-origins.ts";
import { selectedSeeds } from "./tests/resolve-selected-seeds.ts";
import { methodOverloads } from "./tests/resolve-method-overloads.ts";
import { failedWorker } from "./tests/resolve-failed-worker.ts";

for (const extension of ["js", "ts"]) {
  it(`preserves foreign origins when a root is named __proto__ (${extension})`, (test) =>
    prototypeOrigins(test, extension));

  it(`isolates root-specific ambient types when a semantic process takes another root (${extension})`, (test) =>
    ambientIsolation(test, extension));

  it(`keeps separate script globals in parallel snapshots (${extension})`, (test) =>
    scriptGlobals(test, extension));

  it(`keeps cyclic cross-repo targets, overrides and library overloads (${extension})`, (test) =>
    cyclicOrigins(test, extension));

  it(`preserves quiet seeds and library cards during selected-file resolution (${extension})`, (test) =>
    selectedSeeds(test, extension));
}

it("keeps each selected foreign method-contract overload", (test) =>
  methodOverloads(test));

it("rejects failed workers without changing snapshots, seeds or library cards", (test) =>
  failedWorker(test));
