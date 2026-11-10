import { it } from "node:test";
import { reusedProgram } from "./tests/warm-pool/reused-program.ts";
import { externalDeclarationChange } from "./tests/warm-pool/external-declaration-change.ts";
import { idleEviction } from "./tests/warm-pool/idle-eviction.ts";
import { idleExpiration } from "./tests/warm-pool/idle-expiration.ts";
import { committedMemory } from "./tests/warm-pool/committed-memory.ts";
import { oneShotOwnership } from "./tests/warm-pool/one-shot-ownership.ts";
import { dependencyJournals } from "./tests/warm-pool/dependency-journals.ts";
import { staleGenerationRecovery } from "./tests/warm-pool/stale-generation-recovery.ts";
import { partialAcquisitionFailure } from "./tests/warm-pool/partial-acquisition-failure.ts";
import { admissibleBatch } from "./tests/warm-pool/admissible-batch.ts";

it("reuses the actual root owner and API/Program for a one-root follow-up, then refreshes AST and configuration", (test) =>
  reusedProgram(test));

it("refreshes the Program while retaining the API when an actually loaded external declaration changes", (test) =>
  externalDeclarationChange(test));

it("evicts idle sessions and releases shared references, and rejects an impossible working set before worker startup", (test) =>
  idleEviction(test));

it("expires unused root owners while another root receives frequent warm passes", (test) =>
  idleExpiration(test));

it("bounds committed idle memory independently of the active worker count", (test) =>
  committedMemory(test));

it("one-shot ownership releases TS threads before returning the semantic result", (test) =>
  oneShotOwnership(test));

it("a public full command skips dependency journals only when warm retention is explicitly disabled", (test) =>
  dependencyJournals(test));

it("ignores stale generations, invalidates cancelled owners and recovers from an idle worker crash", (test) =>
  staleGenerationRecovery(test));

it("drains partially acquired workers when a later worker constructor fails", (test) =>
  partialAcquisitionFailure(test));

it("starts an admissible batch below the CPU count and evicts idle owners for transition peaks", (test) =>
  admissibleBatch(test));
