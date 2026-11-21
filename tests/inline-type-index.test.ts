/** Inline-контракты пересчитываются для неизменённых потребителей и сохраняются в SQLite. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import type { Fact, FactsMap } from "../src/code-index/fact-graph";
import {
  publish,
  assertCleanEquivalent,
  invalidateSyntaxCache,
  type IndexFixture,
} from "./index-publication-fixture.ts";

function provider(name: string): string {
  return `export function consume(value: { ${name}: () => void }) { value.${name}(); value.${name}(); }\n`;
}

function consumer(name: string): string {
  return `import { consume } from "./api";\nconst callback = () => {};\nconsume({ ${name}: callback });\n`;
}

function fixture(test: TestContext): IndexFixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inline-type-index-"));
  const database = path.join(root, "index.sqlite");
  test.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "api.ts"), provider("handler"));
  fs.writeFileSync(path.join(root, "entry.ts"), consumer("handler"));

  return { root, database };
}

async function publishInline(input: IndexFixture) {
  const { work } = await publish(input);

  return { work, facts: assertCleanEquivalent(input).factsMap };
}

function factsOf(facts: FactsMap, file: string): Fact[] {
  const entry = facts[file];
  assert.ok(entry, `факты ${file}`);

  return entry.facts;
}

function assertLinks(facts: FactsMap, name: string, argumentResolved: boolean) {
  const providerFacts = factsOf(facts, "api.ts");

  const member = providerFacts.find(
    (fact) => fact.role === "decl" && fact.name === name,
  );

  assert.ok(member);

  const owner = providerFacts.find(
    (fact) => fact.role === "decl" && fact.symbol === member.parent,
  );

  assert.equal(owner?.declKind, "type");

  const calls = providerFacts.filter((fact) => fact.role === "call");

  assert.equal(calls.length, 2);

  for (const call of calls) {
    assert.deepEqual(call.origin, { file: "api.ts", symbol: member.symbol });
    assert.equal(call.originResolution?.target, "contract");
  }

  const key = factsOf(facts, "entry.ts").find(
    (fact) => fact.referenceKind === "property-key",
  );

  assert.ok(key);

  if (argumentResolved) {
    assert.deepEqual(key.origin, { file: "api.ts", symbol: member.symbol });
    assert.equal(key.originResolution?.target, "contract");
  }

  else {
    assert.equal(key.origin, undefined);
    assert.equal(key.lib, undefined);
  }
}

async function assertNamedInlineTransition(input: IndexFixture): Promise<void> {
  fs.writeFileSync(
    path.join(input.root, "api.ts"),
    "export type Options = { work: () => void };\nexport function consume(value: Options) { value.work(); value.work(); }\n",
  );

  const named = await publishInline(input);

  assertLinks(
    named.facts,
    "work",
    true,
  );

  fs.writeFileSync(path.join(input.root, "api.ts"), provider("work"));
  const inline = await publishInline(input);

  assertLinks(
    inline.facts,
    "work",
    true,
  );
}

async function assertRemoval(input: IndexFixture): Promise<void> {
  fs.writeFileSync(
    path.join(input.root, "api.ts"),
    "export function consume(value: {}) { return value; }\n",
  );

  const removed = await publishInline(input);

  assert.equal(
    factsOf(removed.facts, "api.ts").some(
      (fact) => fact.role === "decl" && fact.name === "work",
    ),
    false,
  );

  const key = factsOf(removed.facts, "entry.ts").find(
    (fact) => fact.referenceKind === "property-key",
  );

  assert.ok(key);
  assert.equal(key.origin, undefined);
  assert.equal(key.lib, undefined);
}

it("обновляет inline-контракт и ссылки неизменённого потребителя после перезапуска", async (test) => {
  const input = fixture(test);
  const fresh = await publishInline(input);

  assertLinks(
    fresh.facts,
    "handler",
    true,
  );

  invalidateSyntaxCache(input);

  const recovered = await publishInline(input);
  assert.ok(recovered.work.plan?.files.includes("api.ts"));

  assertLinks(
    recovered.facts,
    "handler",
    true,
  );

  fs.writeFileSync(path.join(input.root, "api.ts"), provider("work"));
  const renamed = await publishInline(input);
  assert.deepEqual(renamed.work.plan?.files, ["api.ts"]);
  assert.ok(renamed.work.plan?.resolve?.includes("entry.ts"));

  assertLinks(
    renamed.facts,
    "work",
    false,
  );

  assert.equal(
    factsOf(renamed.facts, "api.ts").some(
      (fact) => fact.role === "decl" && fact.name === "handler",
    ),
    false,
  );

  fs.writeFileSync(path.join(input.root, "entry.ts"), consumer("work"));
  const updated = await publishInline(input);

  assertLinks(
    updated.facts,
    "work",
    true,
  );

  await assertNamedInlineTransition(input);
  await assertRemoval(input);
});
