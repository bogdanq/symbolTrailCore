import { it } from "node:test";
import { sharedSourceCorpus } from "./tests/shared-pool/shared-source-corpus.ts";
import { isolatedRootOwners } from "./tests/shared-pool/isolated-root-owners.ts";
import { capturedForeignMethod } from "./tests/shared-pool/captured-foreign-method.ts";
import { invalidJobRecovery } from "./tests/shared-pool/invalid-job-recovery.ts";

for (const extension of ["js", "ts"]) {
  it(`shares one source corpus between default threads and preserves cross-root facts (${extension})`, (test) =>
    sharedSourceCorpus(test, extension));
}

it(
  "keeps forty root owners isolated while eight threads share one source snapshot",
  { timeout: 30000 },
  (test) => isolatedRootOwners(test),
);

it("resolves a foreign inferred method from the shared source version after disk changes", (test) =>
  capturedForeignMethod(test));

it("rejects an invalid threaded job and can complete a fresh pool afterwards", (test) =>
  invalidJobRecovery(test));
