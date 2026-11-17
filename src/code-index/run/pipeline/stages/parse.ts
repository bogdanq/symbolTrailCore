/** Первая стадия: общий CPU-разбор, готовый файловый граф и планы последующей записи. */
import * as fs from "node:fs";
import { parseFilesInPool } from "../../parse/parse-pool.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import {
  buildRepoIndexAsync,
  type RepoIndex,
  type RootInput,
} from "../../../file-graph/repo/repo-index.ts";
import { openIndexRead } from "../../../../sqlite/store.ts";
import type { IndexProgress } from "../../storage/index-progress.ts";
import { computeChangeSet } from "../persist-plan.ts";
import type { ParseStageResult } from "./types.ts";

/** Планы готовы до Git-стадии, включая восстановленные строки синтаксического кэша. */
async function prepareWritePlans(
  index: RepoIndex,
  dbPath: string,
  blame: boolean,
): Promise<void> {
  const db = openIndexRead(dbPath);

  try {
    for (const snapshot of index.snapshots) {
      if (index.quiet[snapshot.name] || index.plans[snapshot.name]) continue;

      const change = await computeChangeSet(
        db,
        snapshot.name,
        snapshot.path,
        snapshot.fileMap,
        snapshot.alias,
        snapshot.sourceRoot,
        snapshot.exposes,
        snapshot.federationName,
        blame,
        snapshot.context,
      );

      index.plans[snapshot.name] = change.plan;
    }
  }

  finally {
    db.close();
  }
}

export async function runParseStage(
  indexed: RootInput[],
  progress: IndexProgress,
  dbPath: string,
  rebuild = false,
  blame = true,
): Promise<ParseStageResult> {
  const milliseconds = new Map<string, number>();

  const index = await buildRepoIndexAsync(
    indexed,
    createJavascriptPack,
    (done, total) => {
      progress.set(
        "parse",
        done,
        total,
      );
    },
    {
      ...(!rebuild && fs.existsSync(dbPath) ? { dbPath } : {}),
      onParseSpan: (repo, ms) => milliseconds.set(repo, ms),
      parseFiles: parseFilesInPool,
      blame,
    },
  );

  for (const snapshot of index.snapshots) {
    if (index.quiet[snapshot.name]) continue;

    const parsed = snapshot.context?.parsed;

    for (const fileId of Object.keys(snapshot.fileMap)) {
      if (!parsed?.has(fileId)) {
        throw new Error(
          `Parse stage has no result for ${snapshot.name}/${fileId}`,
        );
      }
    }
  }

  progress.log("file-map ready");

  if (!rebuild)
    await prepareWritePlans(
      index,
      dbPath,
      blame,
    );

  return { index, milliseconds };
}
