import { it } from "node:test";
import { nativeInitialization } from "./tests/profile/native-initialization.ts";
import { emptyStage } from "./tests/profile/empty-stage.ts";

it("reports native initialization separately from worker startup and preserves facts", (test) =>
  nativeInitialization(test));

it("reports a zero-job stage without starting a worker or native session", (test) =>
  emptyStage(test));
