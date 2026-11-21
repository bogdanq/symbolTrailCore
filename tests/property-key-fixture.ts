import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import type { FactsMap } from "../src/code-index/fact-graph";
import type { RepoSnapshot } from "../src/sqlite/store.ts";

export const CONTRACT = "contract.ts";
export const ENTRY = "entry.ts";

export type Fixture = { host: string; root: string; database: string };

export function contract(name: string): string {
  return `export type Options = {\n  ${name}: () => void;\n};\n`;
}

export function consumer(name: string): string {
  return `import type { Options } from "./contract";
export const callback = () => {};
export function consume({ ${name}: localHandler = callback }: Options) {
  localHandler();
}
consume({ ${name}: callback }); consume({ ${name}: callback });
export const options: Options = { ${name}: callback };
`;
}

export function fixture(test: TestContext): Fixture {
  const host = fs.mkdtempSync(path.join(os.tmpdir(), "property-index-"));
  const root = path.join(host, "app");
  const database = path.join(host, ".SymbolTrail/db/app/index.sqlite");
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, CONTRACT), contract("handler"));
  fs.writeFileSync(path.join(root, ENTRY), consumer("handler"));
  test.after(() => fs.rmSync(host, { recursive: true, force: true }));

  return { host, root, database };
}

export function propertyKeys(facts: FactsMap) {
  return (
    facts[ENTRY]?.facts.filter(
      (fact) => fact.referenceKind === "property-key",
    ) ?? []
  );
}

export function assertContractLinks(
  snapshot: RepoSnapshot,
  name: string,
): void {
  const declaration = snapshot.factsMap[CONTRACT]?.facts.find(
    (fact) => fact.role === "decl" && fact.name === name,
  );

  assert.ok(declaration);
  const keys = propertyKeys(snapshot.factsMap);
  assert.equal(keys.length, 4);

  for (const key of keys) {
    assert.equal(key.name, name);

    assert.deepEqual(key.origin, {
      file: CONTRACT,
      symbol: declaration.symbol,
    });

    assert.deepEqual(key.originResolution, {
      source: "typescript",
      target: "contract",
    });
  }
}

export function assertUnresolvedKeys(
  snapshot: RepoSnapshot,
  name?: string,
): void {
  const keys = propertyKeys(snapshot.factsMap);
  assert.equal(keys.length, 4);

  for (const key of keys) {
    if (name != null) assert.equal(key.name, name);

    assert.equal(key.origin, undefined);
    assert.equal(key.originResolution, undefined);
  }
}
