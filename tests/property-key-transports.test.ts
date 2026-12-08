import assert from "node:assert/strict";
import fs from "node:fs";
import { it } from "node:test";
import { openIndexRead, readRepo } from "../src/sqlite/store.ts";
import { publish } from "./index-publication-fixture.ts";
import { fixture, propertyKeys } from "./property-key-fixture.ts";
import {
  installMcpHost,
  assertCliOutputs,
  assertStdioOutputs,
} from "./property-key-mcp-fixture.ts";
import {
  querySources,
  assertFindParity,
  assertContextParity,
  assertOriginIndex,
} from "./property-key-query-fixture.ts";

it("согласует maps, SQLite, CLI и новый stdio-процесс на точном объявлении контракта", async (test) => {
  const input = fixture(test);
  await publish(input);
  installMcpHost(input);
  const db = openIndexRead(input.database);
  test.after(() => db.close());
  const snapshot = readRepo(db, "app");
  assert.ok(snapshot);

  const sources = querySources(
    input,
    snapshot,
    db,
  );

  const find = await assertFindParity(sources.maps, sources.sql);

  const context = await assertContextParity(
    sources.mapsIndex,
    sources.sqlIndex,
    snapshot,
  );

  const originAddressPlan = assertOriginIndex(db, snapshot);
  const expected = { find: find.text, context: context.text };
  assertCliOutputs(input, expected);
  await assertStdioOutputs(input, expected);

  test.diagnostic(
    JSON.stringify({
      fixtureFiles: 2,
      facts: Object.values(snapshot.factsMap).reduce(
        (count, file) => count + file.facts.length,
        0,
      ),
      propertyKeys: propertyKeys(snapshot.factsMap).length,
      mapsAndSqlColdMs: find.coldMs,
      sqlRepeatedMs: find.repeatedMs,
      sqlContextColdMs: context.coldMs,
      sqlContextRepeatedMs: context.repeatedMs,
      databaseBytes: fs.statSync(input.database).size,
      originAddressPlan,
    }),
  );
});
