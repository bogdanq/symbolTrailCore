import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { libCards } from "../../../fact-graph/libraries/cards.ts";
import type { FactsMap } from "../../../fact-graph/model/types.ts";

export const PARALLEL = { jobs: 2, executor: "processes" as const };

export function fixtureRepos(
  test: TestContext,
  repositories: Record<string, Record<string, string>>,
): Record<string, string> {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-parallel-"));
  const jobsBefore = process.env.FILEGRAPH_JOBS;
  process.env.FILEGRAPH_JOBS = "2";

  test.after(() => {
    if (jobsBefore === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = jobsBefore;
  });

  test.after(() => fs.rmSync(parent, { recursive: true, force: true }));

  const directories: Record<string, string> = {};

  for (const [name, files] of Object.entries(repositories)) {
    const root = path.join(parent, name);

    directories[name] = root;

    for (const [file, source] of Object.entries(files)) {
      const destination = path.join(root, file);

      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, source);
    }
  }

  return directories;
}

export function assertCatalogsEqual(
  actual: Record<string, FactsMap>,
  expected: Record<string, FactsMap>,
): void {
  assert.deepEqual(actual, expected);
  assert.deepEqual(Object.keys(actual), Object.keys(expected));

  for (const name of Object.keys(expected)) {
    assert.deepEqual(libCards(actual[name]!), libCards(expected[name]!));
  }
}

export function outsidePackage(): Record<string, string> {
  return {
    "node_modules/outside/package.json":
      '{"name":"outside","types":"index.d.ts"}',
    "node_modules/outside/index.d.ts": [
      "export function external(value: number): number;",
      "export function external(value: string): string;",
    ].join("\n"),
  };
}
