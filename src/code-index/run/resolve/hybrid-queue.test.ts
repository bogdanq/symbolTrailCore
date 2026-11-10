import { it } from "node:test";
import { tinyRootSessions } from "./tests/hybrid-queue/tiny-root-sessions.ts";
import { crossRootContracts } from "./tests/hybrid-queue/cross-root-contracts.ts";

it(
  "keeps tiny roots on one TS session each with affinity and default roots scheduling",
  { timeout: 30000 },
  (test) => tinyRootSessions(test),
);

for (const extension of ["js", "ts"]) {
  it(
    `preserves globals, foreign targets and overload cards across queue policies (${extension})`,
    { timeout: 60000 },
    (test) => crossRootContracts(test, extension),
  );
}
