/** Подготовка семантических входов и разрешение фактов локально собранных снимков. */
import { takeParsedFactsOf } from "../../parse/resolution-body.ts";
import type { RepoIndex } from "../../../file-graph/repo/repo-index.ts";
import { buildFactsMapsInParallel } from "../../resolve/resolve.ts";
import type { IndexProgress } from "../../storage/index-progress.ts";
import { prepareResolveInputs } from "./resolve-input.ts";
import { publicationDeclarations } from "./resolve-context.ts";
import type { ResolveStageResult } from "./types.ts";

export async function runResolveStage(
  index: RepoIndex,
  progress: IndexProgress,
  dbPath: string,
  rebuild = false,
): Promise<ResolveStageResult> {
  const changedRoots = index.snapshots.reduce(
    (count, snapshot) => count + (index.quiet[snapshot.name] ? 0 : 1),
    0,
  );

  const milliseconds = new Map<string, number>();
  const resolveFileCounts: Record<string, number> = {};

  if (changedRoots === 0) {
    return { factsByRepo: {}, milliseconds, changedRoots, resolveFileCounts };
  }

  progress.set(
    "types",
    0,
    changedRoots,
  );

  const inputs = prepareResolveInputs(
    index,
    dbPath,
    rebuild,
  );

  let typesDone = 0;
  const tscStart = new Map<string, number>();

  for (const [name, files] of Object.entries(inputs.resolveOnly)) {
    resolveFileCounts[name] = files.size;
  }

  const factsByRepo = await buildFactsMapsInParallel(index.snapshots, {
    ...inputs,
    takeParsedFacts: takeParsedFactsOf,
    onTypes: (repo, phase) => {
      progress.log(`tsc ${repo} ${phase}`);

      if (phase === "start") {
        tscStart.set(repo, performance.now());

        return;
      }

      const started = tscStart.get(repo);

      if (started != null) milliseconds.set(repo, performance.now() - started);

      typesDone += 1;

      progress.set(
        "types",
        typesDone,
        changedRoots,
      );
    },
  });

  progress.set(
    "types",
    changedRoots,
    changedRoots,
  );

  return {
    factsByRepo,
    contextDeclarations: publicationDeclarations(index, inputs.context),
    milliseconds,
    changedRoots,
    resolveFileCounts,
  };
}
