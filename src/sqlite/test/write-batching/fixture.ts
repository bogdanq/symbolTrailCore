/** Граф с перегрузкой и длинным списком кандидатов для проверок пакетной записи. */
import assert from "node:assert/strict";
import { storageFixture } from "../storage.ts";

export const FILE = "папка/модуль.ts";
export const META = { root: "/app", at: "one", configuration: {} };
export const PLAN = { files: [FILE], edges: [], exports: [], blame: [] };
export const DEFAULT_COUNT = 37;
export const CANDIDATE_COUNT = 1000;

export function batchFixture(count = DEFAULT_COUNT) {
  const maps = storageFixture();
  const group = maps.factsMap[FILE];
  assert.ok(group);
  const [target, use] = group.facts;
  assert.ok(target && use);

  const declarations = Array.from({ length: count }, (_, index) => ({
    ...target,
    name: index === 0 ? target.name : `function${index}`,
    symbol: index === 0 ? target.symbol : `${target.symbol}${index}`,
    line: index + 1,
    signature: `function function${index}(): void`,
  }));

  const calls = Array.from({ length: count }, (_, index) => ({
    ...use,
    symbol: `${use.symbol}${index}`,
    line: index + count + 3,
    inClass: target.symbol,
    overrides: target.symbol,
  }));

  const [first] = declarations;
  const [firstCall] = calls;
  assert.ok(first && firstCall);

  firstCall.targetCandidates = {
    reason: "union",
    complete: true,
    targets: Array.from({ length: CANDIDATE_COUNT }, () => ({
      kind: "indexed" as const,
      file: FILE,
      symbol: target.symbol,
      target: "declaration" as const,
    })),
  };

  group.facts = [
    ...declarations,
    { ...first, signature: "function function0(value: string): void" },
    ...calls,
  ];

  return { maps, facts: group.facts, firstCall };
}
