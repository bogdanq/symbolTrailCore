import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { libCards } from "../../../../fact-graph/libraries/cards.ts";
import { createSharedFiles } from "../../../../ts-runtime/shared-files.ts";
import type { ResolveProfile } from "../../profile.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import { fixture } from "./fixtures.ts";
import { assertThreadSources } from "./profile-assertions.ts";

export async function sharedSourceCorpus(test: TestContext, extension: string) {
  const { snapshots, paths } = sharedFixture(test, extension);

  const before = structuredClone(snapshots);

  const inline = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 1 },
  );

  const shared = createSharedFiles(paths);
  const lines: string[] = [];

  test.mock.method(
    console,
    "log",
    (line: string) => lines.push(line),
  );

  process.env.FILEGRAPH_PROFILE = "1";

  const threaded = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 3 },
  );

  delete process.env.FILEGRAPH_PROFILE;

  const forked = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 3, executor: "processes" },
  );

  assert.deepEqual(threaded, inline);
  assert.deepEqual(threaded, forked);
  assert.deepEqual(snapshots, before);

  for (const name of ["left", "right"]) {
    assert.deepEqual(libCards(threaded[name]!), libCards(inline[name]!));

    const call = threaded[name]![`index.${extension}`]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "precise",
    );

    assert.equal(call?.origin?.repo, "provider");
    assert.equal(call?.origin?.file, `model.${extension}`);
    assert.ok(call?.origin?.symbol);
  }

  const profile = sourceProfile(lines);

  assertThreadSources(
    profile,
    paths,
    shared,
    lines,
    3,
  );

  assert.equal(lines[0]!.includes("SharedArrayBuffer"), false);
}

function sharedFixture(test: TestContext, extension: string) {
  return fixture(test, {
    provider: {
      [`index.${extension}`]: 'export { make } from "./model";',
      [`model.${extension}`]:
        'export function make() { return { precise() { return "общий"; } }; }',
    },
    left: {
      [`index.${extension}`]:
        'import { make } from "@shared/provider";\nexport const left = make().precise();',
      [`extra.${extension}`]:
        'import { make } from "@shared/provider";\nexport const extra = make().precise();',
    },
    right: {
      [`index.${extension}`]:
        'import { make } from "@shared/provider";\nexport const right = make().precise();',
      [`extra.${extension}`]:
        'import { make } from "@shared/provider";\nexport const extra = make().precise();',
    },
  });
}

function sourceProfile(lines: string[]): ResolveProfile {
  assert.equal(lines.length, 1);
  assert.ok(lines[0]!.startsWith("profile ts "));

  const profile = JSON.parse(
    lines[0]!.slice("profile ts ".length),
  ) as ResolveProfile;

  assert.equal(profile.executor, "threads");
  assert.equal(profile.workerCount, 3);
  assert.equal(profile.workers.length, 3);

  return profile;
}
