/** Отчёт о длительности стадий; не управляет исполнением конвейера. */
import { jobCap } from "../jobs/pool.ts";
import { logOutput } from "../../../cli/output.ts";
import type { RepoIndex } from "../../file-graph/repo/repo-index.ts";

type PipelineTimes = {
  started: number;
  preparedAt: number;
  parsedAt: number;
  gitAt: number;
  resolvedAt: number;
  publishedAt: number;
  finishedAt: number;
};

export function logPipelineProfile(
  index: RepoIndex,
  options: { roots: number; blame: boolean },
  times: PipelineTimes,
): void {
  if (process.env.FILEGRAPH_PROFILE !== "1") return;

  logOutput(
    "profile pipeline",
    JSON.stringify({
      jobs: jobCap(),
      roots: options.roots,
      files: index.snapshots.reduce(
        (sum, snapshot) => sum + Object.keys(snapshot.fileMap).length,
        0,
      ),
      blame: options.blame,
      prepareMs: times.preparedAt - times.started,
      parseMs: times.parsedAt - times.preparedAt,
      gitMs: times.gitAt - times.parsedAt,
      resolveMs: times.resolvedAt - times.gitAt,
      publishMs: times.publishedAt - times.resolvedAt,
      catalogMs: times.finishedAt - times.publishedAt,
      totalMs: times.finishedAt - times.started,
    }),
  );
}
