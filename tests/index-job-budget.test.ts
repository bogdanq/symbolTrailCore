import { syncBuiltinESMExports } from "node:module";
import { it } from "node:test";
import { buildAndWrite } from "../src/code-index/run/pipeline/index.ts";
import { SCENARIOS, createObservation } from "./index-job-budget/types.ts";
import { fixture, activateBudget } from "./index-job-budget/fixture.ts";
import {
  observeInline,
  observeParse,
} from "./index-job-budget/parse-observers.ts";
import { observeProcesses } from "./index-job-budget/process-observers.ts";
import {
  observeProfiles,
  observeProgress,
} from "./index-job-budget/output-observers.ts";
import {
  assertExecutors,
  assertAssignments,
} from "./index-job-budget/assertions.ts";
import { assertStored } from "./index-job-budget/stored.ts";

for (const scenario of SCENARIOS) {
  it(`shares ${scenario.jobs} parse executors and ${scenario.semanticWorkers} semantic owners across ${scenario.roots} roots with ${scenario.files} files (schedule: ${scenario.schedule ?? "roots"}, empty first: ${scenario.emptyFirst}, files per session: ${scenario.filesPerSession ?? "default"})`, async (test) => {
    const input = fixture(test, scenario);
    const state = createObservation();

    observeInline(
      test,
      input,
      state,
    );

    observeParse(test, state);

    observeProcesses(
      test,
      input,
      state,
    );

    syncBuiltinESMExports();
    observeProfiles(test, state);
    observeProgress(test, state);
    activateBudget(input);

    await buildAndWrite(
      input.roots,
      "budget",
      { writeCatalog: false },
    );

    assertExecutors(input, state);
    assertAssignments(input, state);
    assertStored(input);
  });
}
