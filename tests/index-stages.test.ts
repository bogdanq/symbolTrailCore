import { syncBuiltinESMExports } from "node:module";
import { it } from "node:test";
import { buildAndWrite } from "../src/code-index/run/pipeline/index.ts";
import { fixture } from "./index-stages/fixture.ts";
import {
  observeParse,
  observeResolvers,
  type StageObservation,
} from "./index-stages/observers.ts";
import { observeOutput } from "./index-stages/output.ts";
import { assertProfiles, assertStored } from "./index-stages/assertions.ts";

for (const executor of ["threads", "processes"] as const) {
  it(`completes global parse and blame before starting file resolver workers (${executor})`, async (test) => {
    const input = fixture(test);

    const state: StageObservation = {
      parsed: 0,
      parseFinishedAt: 0,
      resolvers: 0,
      pipelineProfile: {},
    };

    observeParse(test, state);

    observeResolvers(
      test,
      input,
      state,
    );

    syncBuiltinESMExports();
    observeOutput(test, state);
    process.chdir(input.directory);
    process.env.FILEGRAPH_JOBS = "2";
    process.env.FILEGRAPH_PROFILE = "1";
    process.env.GIT_TRACE2_EVENT = input.tracePath;
    process.env.FILEGRAPH_TSC_EXECUTOR = executor;

    await buildAndWrite(
      input.roots,
      "stages",
      { writeCatalog: false, blame: true },
    );

    assertProfiles(input, state);
    assertStored(input);
  });
}
