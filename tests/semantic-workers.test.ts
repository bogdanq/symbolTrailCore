/** Публикация индекса ждёт успешного завершения семантических процессов. */
import { syncBuiltinESMExports } from "node:module";
import { it } from "node:test";
import { fixture } from "./semantic-workers/fixture.ts";
import { createObservation } from "./semantic-workers/observation.ts";
import {
  observeInline,
  observeProcesses,
} from "./semantic-workers/observers.ts";
import {
  runSerial,
  runParallel,
  runQuiet,
  runFailure,
} from "./semantic-workers/scenarios.ts";

it("bounds semantic processes, skips quiet roots and preserves publication after failure", async (test) => {
  const input = fixture(test);
  const state = createObservation();
  observeInline(test, state);

  observeProcesses(
    test,
    input,
    state,
  );

  syncBuiltinESMExports();

  test.mock.method(
    console,
    "log",
    () => {},
  );

  test.mock.method(
    process.stderr,
    "write",
    () => true,
  );

  process.chdir(input.directory);
  process.env.FILEGRAPH_JOBS = "2";
  process.env.FILEGRAPH_TSC_JOBS = "1";
  process.env.FILEGRAPH_TSC_EXECUTOR = "processes";
  const serial = await runSerial(input, state);

  const parallel = await runParallel(
    input,
    state,
    serial,
  );

  const quiet = await runQuiet(
    input,
    state,
    parallel,
  );

  await runFailure(
    input,
    state,
    quiet,
  );
});
