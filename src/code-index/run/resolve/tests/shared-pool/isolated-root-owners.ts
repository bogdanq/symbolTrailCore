import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { FactsMap } from "../../../../fact-graph/model/types.ts";
import { createSharedFiles } from "../../../../ts-runtime/shared-files.ts";
import type { ResolveProfile } from "../../profile.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import { fixture } from "./fixtures.ts";
import { assertThreadSources } from "./profile-assertions.ts";

export async function isolatedRootOwners(test: TestContext) {
  const repositories = rootRepositories();

  const { snapshots, paths } = fixture(
    test,
    repositories,
    { noLib: true },
  );

  process.env.FILEGRAPH_JOBS = "8";

  const inline = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 1 },
  );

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
    { jobs: 8 },
  );

  assert.equal(snapshots.length, 40);
  assert.equal(Object.keys(threaded).length, 40);
  assert.deepEqual(threaded, inline);

  assertRootCalls(threaded);

  assert.equal(lines.length, 1);
  assert.ok(lines[0]!.startsWith("profile ts "));

  const profile = JSON.parse(
    lines[0]!.slice("profile ts ".length),
  ) as ResolveProfile;

  assert.equal(profile.executor, "threads");
  assert.equal(profile.jobCount, 40);
  assert.equal(profile.workerCount, 8);
  assert.equal(profile.workers.length, 8);
  assert.equal(profile.rootContextOpens, 40);
  assert.equal(profile.rootContextCloses, 40);

  assert.deepEqual(
    profile.rootContexts
      .slice()
      .sort((left, right) => left.name.localeCompare(right.name)),
    snapshots
      .map(({ name }) => ({ name, opens: 1, closes: 1 }))
      .sort((left, right) => left.name.localeCompare(right.name)),
  );

  assertThreadSources(
    profile,
    paths,
    createSharedFiles(paths),
    lines,
    8,
  );
}

function assertRootCalls(threaded: Record<string, FactsMap>): void {
  for (const [name, files] of Object.entries(threaded)) {
    const method = files["index.ts"]!.facts.find(
      (fact) => fact.role === "decl" && fact.name === "exact",
    );

    const call = files["index.ts"]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "exact",
    );

    assert.ok(method?.symbol, `Missing method in ${name}`);
    assert.equal(call?.origin?.file, "index.ts");
    assert.equal(call?.origin?.symbol, method.symbol);
  }
}

function rootRepositories() {
  const repositories = Object.fromEntries(
    Array.from({ length: 40 }, (_, index) => [
      `repo-${index}`,
      {
        "index.ts": `export function make() { return { exact() { return ${index}; } }; }\nexport const value = make().exact();`,
      },
    ]),
  );

  return repositories;
}
