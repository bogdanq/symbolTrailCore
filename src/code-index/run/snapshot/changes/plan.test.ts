import assert from "node:assert/strict";
import { it } from "node:test";
import type { StoredRepoState } from "../../../../sqlite/store.ts";
import { fileInventory, withChangedStamps } from "./inventory.ts";
import type { FileProbe, ListedPaths } from "./model.ts";
import { planIndexChange } from "./plan.ts";

function fixture(
  options: {
    touch?: string[];
    present?: string[];
    gone?: string[];
    commitDiff?: string[];
    missingParse?: string[];
    resolveAll?: boolean;
    hash?: string | null;
    stamp?: { size: number; mtimeNs: string } | null;
  } = {},
) {
  const prev: StoredRepoState = {
    headSha: "head",
    parseMissing: options.missingParse,
    files: {
      "a.js": { absPath: "/a.js", contentHash: "same", size: 1, mtimeNs: "1" },
    },
  };

  const list: ListedPaths = {
    head: "head",
    touch: options.touch ?? [],
    gone: options.gone ?? [],
    commitDiff: options.commitDiff ?? [],
    present: new Set(options.present ?? ["a.js"]),
  };

  let hashes = 0;

  const probe: FileProbe = {
    hash: () => {
      hashes += 1;

      return options.hash === undefined ? "same" : options.hash;
    },
    stamp: () =>
      options.stamp === undefined ? { size: 1, mtimeNs: "1" } : options.stamp,
  };

  const inventory = withChangedStamps(
    fileInventory(prev, list),
    prev,
    probe,
  );

  const input = {
    prev,
    list,
    inventory,
    blame: new Set<string>(),
    resolveAll: options.resolveAll ?? false,
  };

  return {
    input,
    probe,
    run: () => planIndexChange(input, probe),
    hashes: () => hashes,
  };
}

it("keeps an unchanged snapshot quiet without hashing content", () => {
  const state = fixture();
  assert.deepEqual(state.run(), { kind: "quiet", fileIds: ["a.js"] });
  assert.equal(state.hashes(), 0);
});

it("updates only stamps when bytes stay the same", () => {
  const state = fixture({ stamp: { size: 1, mtimeNs: "2" } });
  const change = state.run();
  assert.equal(change.kind, "delta");

  if (change.kind !== "delta") return;

  assert.deepEqual(change.parse, []);
  assert.deepEqual(change.plan.stamps, ["a.js"]);
  assert.deepEqual(change.plan.files, []);
});

it("reparses an incomplete cached parse even with an equal hash", () => {
  const state = fixture({ missingParse: ["a.js"] });
  const change = state.run();
  assert.equal(change.kind, "delta");

  if (change.kind !== "delta") return;

  assert.deepEqual(change.parse, ["a.js"]);
  assert.deepEqual(change.plan.blame, ["a.js"]);
});

it("removes a file that disappears between inventory and content read", () => {
  const state = fixture({ touch: ["a.js"], hash: null });
  state.input.blame.add("a.js");
  const change = state.run();
  assert.equal(change.kind, "delta");

  if (change.kind !== "delta") return;

  assert.deepEqual(change.fileIds, []);
  assert.deepEqual(change.parse, []);
  assert.deepEqual(change.plan.blame, []);
  assert.deepEqual([...state.input.inventory.alive], ["a.js"]);
  assert.deepEqual([...state.input.blame], ["a.js"]);
});

it("invalidates history of previously indexed bytes after a commit", () => {
  const state = fixture({ touch: ["a.js"], commitDiff: ["a.js"] });
  const change = state.run();
  assert.equal(change.kind, "delta");

  if (change.kind !== "delta") return;

  assert.deepEqual(change.parse, []);
  assert.deepEqual(change.plan.blame, ["a.js"]);
});

it("resolves unchanged files after configuration changes without reparsing them", () => {
  const state = fixture({ resolveAll: true });
  const change = state.run();
  assert.equal(change.kind, "delta");

  if (change.kind !== "delta") return;

  assert.deepEqual(change.parse, []);
  assert.deepEqual(change.plan.resolve, ["a.js"]);
  assert.deepEqual(change.plan.edges, ["a.js"]);
  assert.deepEqual(change.plan.exports, ["a.js"]);
});

it("does not hash paths already known to be deleted", () => {
  const state = fixture({ touch: ["a.js"], present: [], gone: ["a.js"] });
  const change = state.run();
  assert.equal(change.kind, "delta");
  assert.equal(state.hashes(), 0);
});

it("propagates a probe failure without converting it into a quiet snapshot", () => {
  const state = fixture({ touch: ["a.js"] });
  const failure = new Error("read failed");

  state.probe.hash = () => {
    throw failure;
  };

  assert.throws(state.run, (error) => error === failure);
});
