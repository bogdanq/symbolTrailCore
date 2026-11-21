import assert from "node:assert/strict";
import type { BudgetInput, Observation } from "./types.ts";

export function assertExecutors(input: BudgetInput, state: Observation): void {
  const { scenario } = input;
  assert.equal(state.pools.size, 1);
  assert.equal([...state.pools][0]?.options.maxThreads, scenario.jobs);
  assert.equal(state.maximumExecutors, scenario.jobs);

  assert.equal(
    state.forks,
    scenario.semanticWorkers === 1 ? 0 : scenario.semanticWorkers,
  );

  assert.equal(state.semanticExecutors, 0);
  assert.equal(state.parseExecutors, 0);
  assert.equal(state.parsed.length, input.expectedFiles);

  const expectedSessions =
    scenario.roots === 1
      ? scenario.semanticWorkers
      : scenario.roots - Number(scenario.emptyFirst);

  assert.deepEqual(state.profiles, [
    {
      workerCount: scenario.semanticWorkers,
      jobCount: input.expectedFiles,
      sessions: expectedSessions,
    },
  ]);

  assert.equal(
    [...state.opened.values()].reduce((sum, count) => sum + count, 0),
    expectedSessions,
  );

  assert.match(
    state.progress.join(""),
    new RegExp(
      `parse\\s+100%\\s+${input.expectedFiles}/${input.expectedFiles} files`,
    ),
  );
}

export function assertAssignments(
  input: BudgetInput,
  state: Observation,
): void {
  const { scenario } = input;

  if (state.forks > 0) {
    assert.equal(
      [...state.assigned.values()].flat().length,
      input.expectedFiles,
    );

    assert.equal(
      [...state.assigned.values()].filter((jobs) => jobs.length > 0).length,
      scenario.semanticWorkers,
    );

    const assignedKeys = [...state.assigned.values()]
      .flat()
      .map(({ name, fileId }) => `${name}/${fileId}`);

    assert.equal(new Set(assignedKeys).size, input.expectedFiles);

    assert.deepEqual(
      assignedKeys.sort(),
      state.parsed.map(({ repo, fileId }) => `${repo}/${fileId}`).sort(),
    );
  }

  for (const [index, root] of input.roots.entries()) {
    if (index === 0 && scenario.emptyFirst) continue;

    const expectedOwners = scenario.roots === 1 ? scenario.semanticWorkers : 1;

    assert.equal(state.opened.get(root.name), expectedOwners);

    if (state.forks > 0) {
      const owners = [...state.assigned.values()].filter((jobs) =>
        jobs.some((job) => job.name === root.name),
      );

      assert.equal(owners.length, expectedOwners);
    }
  }
}
