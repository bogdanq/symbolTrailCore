import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { libCards } from "../../../../fact-graph/libraries/cards.ts";
import type { RootSnapshot } from "../../../../file-graph/repo/repo-index.ts";
import type { ResolveProfile } from "../../profile.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import type { SemanticResolveOptions } from "../../scheduling.ts";
import {
  OUTSIDE,
  assertCatalogsEqual,
  fixture,
  holdFilePairs,
} from "./fixtures.ts";

export async function tinyRootSessions(test: TestContext) {
  const snapshots = tinySnapshots(test);

  const before = structuredClone(snapshots);
  const profiles: string[] = [];
  process.env.FILEGRAPH_PROFILE = "1";

  test.mock.method(
    console,
    "log",
    (line: string) => profiles.push(line),
  );

  const run = createProfiledRun(
    snapshots,
    profiles,
    before,
  );

  const restore = holdFilePairs(test);
  let baseline: Awaited<ReturnType<typeof run>>;

  try {
    baseline = await run("files");
  }

  finally {
    restore();
  }

  assert.equal(baseline.profile.nativeSessionCount, 8);
  assert.equal(baseline.profile.rootContextOpens, 8);
  assert.equal(baseline.profile.rootContextCloses, 8);

  for (const schedule of ["affinity", undefined] as const) {
    const actual = await run(schedule);
    assertCatalogsEqual(actual.facts, baseline.facts);
    assert.equal(actual.profile.schedule, schedule ?? "roots");
    assert.equal(actual.profile.nativeSessionCount, 4);
    assert.equal(actual.profile.rootContextOpens, 4);
    assert.equal(actual.profile.rootContextCloses, 4);

    assert.deepEqual(
      actual.profile.rootContexts
        .slice()
        .sort((left, right) => left.name.localeCompare(right.name)),
      snapshots.map(({ name }) => ({ name, opens: 1, closes: 1 })),
    );

    for (const facts of Object.values(actual.facts)) {
      const cards = libCards(facts);
      assert.equal(cards.length, 2);

      assert.deepEqual(
        cards.filter((card) => card.signature == null),
        [
          {
            pkg: "outside",
            name: "external",
            symbol: "index.d.ts/external().",
          },
        ],
      );
    }
  }
}

function tinySnapshots(test: TestContext) {
  const snapshots = fixture(
    test,
    Object.fromEntries(
      Array.from({ length: 4 }, (_, root) => [
        `tiny-${root}`,
        {
          ...OUTSIDE,
          ...Object.fromEntries(
            Array.from({ length: 2 }, (_, file) => [
              `file-${file}.ts`,
              `import { external } from "outside";
export function make${file}() { return { exact${file}() {} }; }
make${file}().exact${file}();
external(${root});`,
            ]),
          ),
        },
      ]),
    ),
  );

  return snapshots;
}

function createProfiledRun(
  snapshots: RootSnapshot[],
  profiles: string[],
  before: RootSnapshot[],
) {
  return async (schedule?: SemanticResolveOptions["schedule"]) => {
    const count = profiles.length;

    const facts = await buildFactsMapsInParallel(
      snapshots,
      undefined,
      schedule === undefined ? { jobs: 2 } : { jobs: 2, schedule },
    );

    assert.equal(profiles.length, count + 1);
    const line = profiles[profiles.length - 1]!;
    assert.ok(line.startsWith("profile ts "));

    const profile = JSON.parse(
      line.slice("profile ts ".length),
    ) as ResolveProfile;

    assert.equal(profile.jobCount, 8);
    assert.equal(profile.workerCount, 2);
    assert.deepEqual(snapshots, before);

    return { facts, profile };
  };
}
