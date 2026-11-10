import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prepareFactsMaps } from "../../../fact-graph/builder/prepare.ts";
import { buildRepoIndex } from "../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { contextOf, jobsOf } from "../jobs.ts";

const PROCESS_EXIT_WAIT_MS = 1000;

const PROCESS_EXIT_POLL_MS = 20;

export function fixture(
  test: TestContext,
  repositories: Record<string, Record<string, string>>,
) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "file-resolver-"));
  const previous = process.env.FILEGRAPH_JOBS;
  process.env.FILEGRAPH_JOBS = "2";

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previous;

    fs.rmSync(directory, { recursive: true, force: true });
  });

  const roots = Object.entries(repositories).map(([name, files]) => {
    const root = path.join(directory, name);

    for (const [file, code] of Object.entries(files)) {
      const target = path.join(root, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, code);
    }

    return { name, path: root };
  });

  const { snapshots } = buildRepoIndex(roots, createJavascriptPack);
  const prepared = prepareFactsMaps(snapshots);

  return {
    directory,
    snapshots,
    context: contextOf(snapshots, prepared.catalog),
    jobs: jobsOf(snapshots, prepared),
  };
}

export async function assertProcessExited(
  pid: number,
  message: string,
): Promise<void> {
  const deadline = performance.now() + PROCESS_EXIT_WAIT_MS;

  while (true) {
    try {
      process.kill(pid, 0);
    }

    catch (error) {
      if (
        !(error instanceof Error) ||
        !("code" in error) ||
        error.code !== "ESRCH"
      )
        throw error;

      return;
    }

    if (performance.now() >= deadline) assert.fail(`${message}: PID ${pid}`);

    await new Promise((resolve) => setTimeout(resolve, PROCESS_EXIT_POLL_MS));
  }
}
