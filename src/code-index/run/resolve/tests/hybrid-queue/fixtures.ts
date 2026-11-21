import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";
import { libCards } from "../../../../fact-graph/libraries/cards.ts";
import type { FactsMap } from "../../../../fact-graph/model/types.ts";
import {
  buildRepoIndex,
  type RootSnapshot,
} from "../../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";

export const OUTSIDE = {
  "node_modules/outside/package.json":
    '{"name":"outside","types":"index.d.ts"}',
  "node_modules/outside/index.d.ts": [
    "export function external(value: number): number;",
    "export function external(value: string): string;",
  ].join("\n"),
};

export function fixture(
  test: TestContext,
  repositories: Record<string, Record<string, string>>,
): RootSnapshot[] {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "hybrid-resolver-"));

  const previous = {
    jobs: process.env.FILEGRAPH_JOBS,
    profile: process.env.FILEGRAPH_PROFILE,
    schedule: process.env.FILEGRAPH_TSC_SCHEDULE,
    filesPerSession: process.env.FILEGRAPH_TSC_FILES_PER_SESSION,
    executor: process.env.FILEGRAPH_TSC_EXECUTOR,
  };

  process.env.FILEGRAPH_JOBS = "2";
  process.env.FILEGRAPH_TSC_EXECUTOR = "processes";
  delete process.env.FILEGRAPH_PROFILE;
  delete process.env.FILEGRAPH_TSC_SCHEDULE;
  delete process.env.FILEGRAPH_TSC_FILES_PER_SESSION;

  test.after(() => {
    if (previous.jobs === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previous.jobs;

    if (previous.profile === undefined) delete process.env.FILEGRAPH_PROFILE;

    else process.env.FILEGRAPH_PROFILE = previous.profile;

    if (previous.schedule === undefined)
      delete process.env.FILEGRAPH_TSC_SCHEDULE;

    else process.env.FILEGRAPH_TSC_SCHEDULE = previous.schedule;

    if (previous.filesPerSession === undefined)
      delete process.env.FILEGRAPH_TSC_FILES_PER_SESSION;

    else process.env.FILEGRAPH_TSC_FILES_PER_SESSION = previous.filesPerSession;

    if (previous.executor === undefined)
      delete process.env.FILEGRAPH_TSC_EXECUTOR;

    else process.env.FILEGRAPH_TSC_EXECUTOR = previous.executor;

    test.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const roots = Object.entries(repositories).map(([name, files]) => {
    const root = path.join(directory, name);

    for (const [file, source] of Object.entries(files)) {
      const absolute = path.join(root, file);
      fs.mkdirSync(path.dirname(absolute), { recursive: true });
      fs.writeFileSync(absolute, source);
    }

    return { name, path: root };
  });

  return buildRepoIndex(roots, createJavascriptPack).snapshots;
}

export function assertCatalogsEqual(
  actual: Record<string, FactsMap>,
  expected: Record<string, FactsMap>,
): void {
  assert.deepEqual(actual, expected);

  for (const name of Object.keys(expected)) {
    assert.deepEqual(libCards(actual[name]!), libCards(expected[name]!));
  }
}

export { holdFilePairs } from "./file-pairs.ts";
