/** Проверяем сохранённые факты до обращения к отдельному процессу MCP. */
import assert from "node:assert/strict";
import {
  buildFactsMap,
  type Fact,
} from "../../../code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../code-index/lang/index.ts";
import { openIndexRead, readFactsMap } from "../../../sqlite/store.ts";

const pair = ["save", "remove"];
const triple = [...pair, "archive"];

type Scenario = {
  consumer: string;
  binding?: string;
  names: string[];
};

const scenarios: Scenario[] = [
  { consumer: "two", names: pair },
  { consumer: "three", names: triple },
  { consumer: "boundPair", binding: "f1", names: pair },
  { consumer: "boundTriple", binding: "invoke", names: triple },
];

export type StoredCall = {
  consumer: string;
  name: string;
  local?: Fact;
  targets: Fact[];
  line: number;
};

export function indexSources(root: string) {
  const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

  return { fileMap, factsMap: buildFactsMap(fileMap) };
}

export function storedFacts(database: string, repo: string, file: string) {
  const db = openIndexRead(database);

  try {
    const entry = readFactsMap(db, repo)[file];
    assert.ok(entry, file);

    return entry.facts;
  }

  finally {
    db.close();
  }
}

function checkCandidates(
  file: string,
  facts: Fact[],
  declarations: Map<string, Fact>,
  { consumer, binding, names }: Scenario,
): StoredCall {
  const calls = facts.filter(
    (fact) =>
      fact.role === "call" &&
      fact.object === (binding ? undefined : "res") &&
      fact.name === (binding ?? "f1"),
  );

  assert.equal(
    calls.length,
    1,
    consumer,
  );

  const [call] = calls;
  assert.ok(call, consumer);
  assert.equal(call.origin, undefined);
  assert.equal(call.targetCandidates?.reason, "union");
  assert.equal(call.targetCandidates.complete, true);
  const stored = call.targetCandidates.targets;
  assert.equal(stored.length, names.length);

  const targets = names.map((name) => {
    const declaration = declarations.get(name);
    assert.ok(declaration, name);

    assert.ok(
      stored.some(
        (target) =>
          target.kind === "indexed" &&
          target.file === file &&
          target.target === "declaration" &&
          target.symbol === declaration.symbol,
      ),
      `${consumer} → ${name}`,
    );

    return declaration;
  });

  const result = {
    consumer,
    name: call.object ? `${call.object}.${call.name}` : call.name,
    targets,
    line: call.line,
  };

  if (!binding) return result;

  const local = facts.find(
    (fact) => fact.declKind === "variable" && fact.name === binding,
  );

  assert.ok(local, binding);
  assert.deepEqual(call.binding, { file, symbol: local.symbol });

  return { ...result, local };
}

function checkExact(file: string, factory: Fact[], consumer: Fact[]) {
  const save = factory.find(
    (fact) => fact.declKind === "function" && fact.name === "save",
  );

  const run = consumer.find(
    (fact) => fact.declKind === "variable" && fact.name === "run",
  );

  assert.ok(save, "createApi.save");
  assert.ok(run, "exact.run");

  const calls = consumer.filter(
    (fact) => fact.role === "call" && fact.name === "run",
  );

  assert.equal(calls.length, 2);

  for (const call of calls) {
    assert.deepEqual(call.origin, { file, symbol: save.symbol });
    assert.deepEqual(call.binding, { file, symbol: run.symbol });
    assert.equal(call.targetCandidates, undefined);
  }

  return { save, run };
}

export function readStoredCalls(database: string, repo: string, file: string) {
  const declarations = new Map<string, Fact>();
  const byFunction = new Map<string, Fact[]>();

  for (const fact of storedFacts(
    database,
    repo,
    file,
  )) {
    if (!fact.inFunction) {
      if (fact.role === "decl") declarations.set(fact.name, fact);

      continue;
    }

    const facts = byFunction.get(fact.inFunction) ?? [];
    facts.push(fact);
    byFunction.set(fact.inFunction, facts);
  }

  const calls = scenarios.map((scenario) =>
    checkCandidates(
      file,
      byFunction.get(scenario.consumer) ?? [],
      declarations,
      scenario,
    ),
  );

  const exact = checkExact(
    file,
    byFunction.get("createApi") ?? [],
    byFunction.get("exact") ?? [],
  );

  return { calls, ...exact };
}
