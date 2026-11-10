import type { IndexProgress } from "../storage/index-progress.ts";
import type { PreparedIndex, IndexOptions } from "./input.ts";
import { runParseStage } from "./stages/parse.ts";
import { runGitStage } from "./stages/git.ts";
import { runResolveStage } from "./stages/resolve.ts";

export async function computeStages(
  input: PreparedIndex,
  progress: IndexProgress,
  options: IndexOptions,
  blame: boolean,
) {
  const parsed = await runParseStage(
    input.indexed,
    progress,
    input.dbPath,
    options.rebuild,
    blame,
  );

  const parsedAt = performance.now();
  options.signal?.throwIfAborted();

  const git = await runGitStage(
    parsed.index,
    progress,
    blame,
  );

  const gitAt = performance.now();
  options.signal?.throwIfAborted();

  const resolved = await runResolveStage(
    parsed.index,
    progress,
    input.dbPath,
    options.rebuild,
  );

  const resolvedAt = performance.now();

  return {
    results: { parsed, git, resolved },
    times: { parsedAt, gitAt, resolvedAt },
  };
}
