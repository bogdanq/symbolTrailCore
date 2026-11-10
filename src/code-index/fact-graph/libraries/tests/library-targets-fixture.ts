/** Общие данные и проверки внешних целей через публичный вход индексатора. */
import assert from "node:assert/strict";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import { libCards } from "../cards.ts";
import type { Fact, FactsMap } from "../../model/types.ts";

const DECLARATIONS = [
  "export function fun(value: number): number;",
  "export function fun(value: string): string;",
  "export const callable: (value: number) => number;",
  "export const val: number;",
  "export class Cls { run(): void; }",
  "export interface Options { enabled: boolean; }",
  "export type Value = string | number;",
  "export namespace space {",
  "  function work(): void;",
  "  const item: number;",
  "}",
].join("\n");

export function withLibraryFacts(
  files: Record<string, string>,
  run: (facts: FactsMap) => void,
): void {
  withFixture(
    {
      "node_modules/outside/package.json":
        '{"name":"outside","types":"index.d.ts"}',
      "node_modules/outside/index.d.ts": DECLARATIONS,
      ...files,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      run(buildFactsMap(fileMap));
    },
  );
}

export function fileFacts(factsMap: FactsMap, file: string): Fact[] {
  const entry = factsMap[file];

  assert.ok(entry, `facts for ${file}`);

  return entry.facts;
}

export function findFact(
  factsMap: FactsMap,
  file: string,
  role: Fact["role"],
  name: string,
  line?: number,
): Fact {
  const fact = fileFacts(factsMap, file).find(
    (candidate) =>
      candidate.role === role &&
      candidate.name === name &&
      (line == null || candidate.line === line),
  );

  assert.ok(fact, `${role} ${name} at ${file}:${line ?? "any"}`);

  return fact;
}

export function assertExternalFact(
  factsMap: FactsMap,
  file: string,
  role: Fact["role"],
  name: string,
  line: number,
  targetName = name,
): Fact {
  const fact = findFact(
    factsMap,
    file,
    role,
    name,
    line,
  );

  assert.ok(fact.lib, `${role} ${name} library target`);

  assert.equal(
    fact.lib.pkg,
    "outside",
    `${role} ${name} package`,
  );

  assert.equal(
    fact.lib.name,
    targetName,
    `${role} ${name} target`,
  );

  assert.equal(fact.origin, undefined);

  const imported =
    !fact.object &&
    fileFacts(factsMap, file).find(
      (candidate) => candidate.name === name && candidate.importBinding,
    );

  if (imported) {
    assert.deepEqual(fact.binding, { file, symbol: imported.symbol });
  }

  assert.ok(fact.lib.i != null, `${role} ${name} card index`);
  const card = libCards(factsMap)[fact.lib.i];

  assert.ok(card, `${role} ${name} registered card`);
  assert.equal(card.pkg, "outside");
  assert.equal(card.name, targetName);

  if (role !== "call") assert.equal(card.signature, undefined);

  return fact;
}

export function librarySignature(factsMap: FactsMap, fact: Fact): string {
  assert.ok(fact.lib?.i != null, `${fact.name} card index`);
  const card = libCards(factsMap)[fact.lib.i];

  assert.ok(card?.signature, `${fact.name} library signature`);

  return card.signature;
}
