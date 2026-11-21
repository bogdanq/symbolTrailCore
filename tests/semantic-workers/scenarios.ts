import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildAndWrite } from "../../src/code-index/run/pipeline/index.ts";
import type { SemanticInput } from "./fixture.ts";
import type { SemanticObservation } from "./observation.ts";
import { readStored, type StoredSemantic } from "./stored.ts";

export async function runSerial(
  input: SemanticInput,
  state: SemanticObservation,
): Promise<StoredSemantic> {
  await buildAndWrite(
    input.roots,
    "semantic",
    { writeCatalog: false },
  );

  const serial = readStored(input);

  assert.ok(serial.publication);
  assert.equal(serial.files, 130);
  assert.equal(state.semanticForks, 0);
  assert.equal(state.sharedInitializations, 0);
  assert.equal(state.fileJobs, 0);
  assert.equal(state.shutdownAcks, 0);
  assert.equal(state.inlineSessions, 2);
  assert.deepEqual(state.inlinePrograms, [1, 1]);

  const precise = serial.facts.app!["index.ts"]!.facts.find(
    (fact) => fact.role === "call" && fact.name === "precise",
  );

  assert.equal(precise?.origin?.repo, "lib");
  assert.ok(precise?.origin?.symbol);

  for (const root of input.roots) {
    assert.ok(
      serial.configuration[root.name]?.[path.join(root.path, "tsconfig.json")],
    );
  }

  return serial;
}

export async function runParallel(
  input: SemanticInput,
  state: SemanticObservation,
  serial: StoredSemantic,
): Promise<StoredSemantic> {
  state.forks = 0;
  state.semanticForks = 0;
  state.sharedInitializations = 0;
  state.fileJobs = 0;
  state.shutdownAcks = 0;
  process.env.FILEGRAPH_TSC_JOBS = "2";

  await buildAndWrite(
    input.roots,
    "semantic",
    { writeCatalog: false, rebuild: true },
  );

  const parallel = readStored(input);

  assert.equal(state.semanticForks, 2);
  assert.equal(state.sharedInitializations, 2);
  assert.equal(state.fileJobs, 130);
  assert.equal(state.shutdownAcks, 2);
  assert.equal(state.maximumActive, 2);
  assert.equal(state.active, 0);
  assert.notEqual(parallel.publication, serial.publication);
  assert.deepEqual(parallel.facts, serial.facts);
  assert.deepEqual(parallel.configuration, serial.configuration);

  return parallel;
}

export async function runQuiet(
  input: SemanticInput,
  state: SemanticObservation,
  parallel: StoredSemantic,
): Promise<StoredSemantic> {
  state.forks = 0;
  state.semanticForks = 0;

  await buildAndWrite(
    input.roots,
    "semantic",
    { writeCatalog: false },
  );

  const beforeFailure = readStored(input);

  assert.equal(state.forks, 0);
  assert.equal(state.semanticForks, 0);
  assert.equal(state.inlineSessions, 2);
  assert.deepEqual(beforeFailure.facts, parallel.facts);
  assert.deepEqual(beforeFailure.configuration, parallel.configuration);

  return beforeFailure;
}

export async function runFailure(
  input: SemanticInput,
  state: SemanticObservation,
  beforeFailure: StoredSemantic,
): Promise<void> {
  fs.writeFileSync(input.badWorker, "process.exit(1);\n");

  fs.writeFileSync(
    path.join(input.roots[1]!.path, "index.ts"),
    'import { make } from "@x/lib";\nmake().precise();\nmake().precise();',
  );

  fs.writeFileSync(
    path.join(input.roots[1]!.path, "tsconfig.json"),
    JSON.stringify({
      ...input.configuration,
      compilerOptions: { ...input.configuration.compilerOptions, strict: true },
    }),
  );

  state.failSemantic = true;

  await assert.rejects(
    buildAndWrite(
      input.roots,
      "semantic",
      { writeCatalog: false, rebuild: true },
    ),
    /Semantic worker exited before completion: 1/,
  );

  assert.equal(state.semanticForks, 2);
  assert.equal(state.active, 0);
  assert.deepEqual(readStored(input), beforeFailure);
}
