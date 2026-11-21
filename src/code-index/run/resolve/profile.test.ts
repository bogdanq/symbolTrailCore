import { it } from "node:test";
import { nativeInitialization } from "./tests/profile/native-initialization.ts";
import { emptyStage } from "./tests/profile/empty-stage.ts";
import { warmTiming } from "./tests/profile/warm-timing.ts";

it("reports native initialization separately from worker startup and preserves facts", (test) =>
  nativeInitialization(test));

it("reports a zero-job stage without starting a worker or native session", (test) =>
  emptyStage(test));

for (const retain of [false, true]) {
  it(`partitions warm acquisition, delayed readiness and release without overlap (retain=${retain})`, (test) =>
    warmTiming(test, retain));
}
