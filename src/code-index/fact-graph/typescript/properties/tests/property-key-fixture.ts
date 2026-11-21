import assert from "node:assert/strict";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";
import type { Fact, FactsMap } from "../../../model/types.ts";

export function withFacts(
  files: Record<string, string>,
  check: (factsMap: FactsMap) => void,
): void {
  withFixture(files, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

    check(buildFactsMap(fileMap));
  });
}

export function factsOf(factsMap: FactsMap, file: string): Fact[] {
  const entry = factsMap[file];

  assert.ok(entry, file);

  return entry.facts;
}

export function declaration(facts: Fact[], name: string, owner?: string): Fact {
  const fact = facts.find(
    (candidate) =>
      candidate.role === "decl" &&
      candidate.name === name &&
      (owner == null || candidate.inClass === owner),
  );

  assert.ok(fact, `объявление ${owner ?? ""}.${name}`);

  return fact;
}

export function namePosition(
  code: string,
  marker: string,
  name: string,
): number {
  const markerStart = code.indexOf(marker);
  const nameStart = marker.indexOf(name);

  assert.ok(markerStart >= 0, marker);
  assert.ok(nameStart >= 0, name);

  return markerStart + nameStart;
}

export function referenceAt(
  facts: Fact[],
  code: string,
  start: number,
  name: string,
  propertyKey: boolean,
): Fact {
  const reference = facts.find(
    (fact) =>
      fact.role === "ref" &&
      fact.name === name &&
      fact.name_start === start &&
      (fact.referenceKind === "property-key") === propertyKey,
  );

  assert.ok(reference, `${propertyKey ? "ключ" : "значение"} ${name}@${start}`);
  assert.equal(reference.name_end, start + name.length);
  assert.equal(code.slice(reference.name_start, reference.name_end), name);

  return reference;
}

export function assertContract(
  reference: Fact,
  target: Fact,
  file: string,
): void {
  assert.deepEqual(reference.origin, { file, symbol: target.symbol });

  assert.deepEqual(reference.originResolution, {
    source: "typescript",
    target: "contract",
  });
}

export function referenceAtMarker(
  facts: Fact[],
  code: string,
  marker: string,
  name: string,
  propertyKey: boolean,
): Fact {
  return referenceAt(
    facts,
    code,
    namePosition(
      code,
      marker,
      name,
    ),
    name,
    propertyKey,
  );
}

export function functionDeclaration(facts: Fact[], name: string): Fact {
  const fact = facts.find(
    (candidate) =>
      candidate.role === "decl" &&
      candidate.declKind === "function" &&
      candidate.name === name,
  );

  assert.ok(fact, `функция ${name}`);

  return fact;
}

export function assertContractKeys(
  facts: Fact[],
  code: string,
  markers: string[],
  target: Fact,
  file: string,
  name = "handler",
): void {
  for (const marker of markers) {
    assertContract(
      referenceAtMarker(
        facts,
        code,
        marker,
        name,
        true,
      ),
      target,
      file,
    );
  }
}

export function assertValueOrigin(
  facts: Fact[],
  code: string,
  marker: string,
  target: Fact,
  file: string,
): void {
  assert.deepEqual(
    referenceAtMarker(
      facts,
      code,
      marker,
      target.name,
      false,
    ).origin,
    { file, symbol: target.symbol },
  );
}

export function assertCallOrigin(
  facts: Fact[],
  name: string,
  target: Fact,
  file: string,
): void {
  assert.deepEqual(
    facts.find((fact) => fact.role === "call" && fact.name === name)?.origin,
    { file, symbol: target.symbol },
  );
}
