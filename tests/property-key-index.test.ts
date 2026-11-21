import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import {
  publish,
  assertCleanEquivalent,
  invalidateSyntaxCache,
} from "./index-publication-fixture.ts";
import {
  CONTRACT,
  ENTRY,
  fixture,
  contract,
  consumer,
  assertContractLinks,
  assertUnresolvedKeys,
} from "./property-key-fixture.ts";

it("обновляет named-контракты после rename/delete и пересчитывает старый синтаксический кэш", async (test) => {
  const input = fixture(test);
  const fresh = await publish(input);
  assertContractLinks(assertCleanEquivalent(input), "handler");
  invalidateSyntaxCache(input, ENTRY);

  const recovered = await publish(input);
  assert.ok(recovered.work.plan?.files.includes(ENTRY));
  assertContractLinks(assertCleanEquivalent(input), "handler");

  fs.writeFileSync(path.join(input.root, CONTRACT), contract("work"));
  const renamedContract = await publish(input);
  const unresolved = assertCleanEquivalent(input);
  assert.deepEqual(renamedContract.work.plan?.files, [CONTRACT]);
  assert.ok(renamedContract.work.plan?.resolve?.includes(ENTRY));
  assertUnresolvedKeys(unresolved);

  fs.writeFileSync(path.join(input.root, ENTRY), consumer("work"));
  const renamedKeys = await publish(input);
  assert.deepEqual(renamedKeys.work.plan?.files, [ENTRY]);
  assertContractLinks(assertCleanEquivalent(input), "work");

  fs.writeFileSync(
    path.join(input.root, CONTRACT),
    "export type Options = {};\n",
  );

  const removed = await publish(input);
  const afterRemoval = assertCleanEquivalent(input);
  assert.deepEqual(removed.work.plan?.files, [CONTRACT]);
  assertUnresolvedKeys(afterRemoval, "work");

  test.diagnostic(
    JSON.stringify({
      fixtureFiles: 2,
      freshMs: fresh.elapsedMs,
      recoverCacheMs: recovered.elapsedMs,
      renameContractMs: renamedContract.elapsedMs,
      renameKeysMs: renamedKeys.elapsedMs,
      deletePropertyMs: removed.elapsedMs,
      databaseBytes: fs.statSync(input.database).size,
    }),
  );
});
