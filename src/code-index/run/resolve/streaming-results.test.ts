import { it } from "node:test";
import { outOfOrderResults } from "./tests/streaming-results/out-of-order-results.ts";
import { originalLibraryRegistry } from "./tests/streaming-results/original-library-registry.ts";
import { retainedRootAssignment } from "./tests/streaming-results/retained-root-assignment.ts";
import { patchNegotiation } from "./tests/streaming-results/patch-negotiation.ts";
import { disabledTelemetry } from "./tests/streaming-results/disabled-telemetry.ts";

it("materializes only admitted payloads and folds out-of-order answers without a result backlog", () =>
  outOfOrderResults());

it("keeps descriptors free of fact copies and materializes against the original library registry", () =>
  originalLibraryRegistry());

it("assigns a retained root before context selection while respecting the one-owner policy", () =>
  retainedRootAssignment());

it("negotiates patch payloads while retaining the old workerURL library contract", () =>
  patchNegotiation());

it("does not traverse result payloads for telemetry when profiling is disabled", () =>
  disabledTelemetry());
