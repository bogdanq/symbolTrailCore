/** Стадия Git: общая очередь файлов всех репозиториев без JS-воркеров. */
import type { RepoIndex } from "../../../file-graph/repo/repo-index.ts";
import {
  collectBlameMany,
  type BlameInput,
} from "../../../git/collect-blame-many.ts";
import type { BlameCollect } from "../../../git/collect-blame.ts";
import type { IndexProgress } from "../../storage/index-progress.ts";
import type { GitStageResult } from "./types.ts";

/** Асинхронные команды Git выполняются дочерними процессами в общем бюджете. */
export async function runGitStage(
  index: RepoIndex,
  progress: IndexProgress,
  enabled = true,
): Promise<GitStageResult> {
  if (!enabled) {
    progress.set(
      "blame",
      0,
      0,
    );

    return {
      collected: new Map<string, BlameCollect>(),
      milliseconds: new Map<string, number>(),
    };
  }

  const inputs: BlameInput[] = [];

  for (const snapshot of index.snapshots) {
    if (index.quiet[snapshot.name]) continue;

    const plan = index.plans[snapshot.name];
    const ids = plan ? plan.blame : Object.keys(snapshot.fileMap);

    inputs.push({
      name: snapshot.name,
      gitCwd: snapshot.path,
      files: ids.flatMap((id) => {
        const file = snapshot.fileMap[id];

        return file ? [{ id, absPath: file.absPath }] : [];
      }),
    });
  }

  const total = inputs.reduce((sum, input) => sum + input.files.length, 0);

  const milliseconds = new Map<string, number>();
  let done = 0;

  progress.set(
    "blame",
    0,
    total,
  );

  const collected = await collectBlameMany(
    inputs,
    () => {
      done += 1;

      progress.set(
        "blame",
        done,
        total,
      );
    },
    {
      onSpan: (repo, ms) => {
        milliseconds.set(repo, ms);
      },
    },
  );

  progress.set(
    "blame",
    done,
    done,
  );

  return { collected, milliseconds };
}
