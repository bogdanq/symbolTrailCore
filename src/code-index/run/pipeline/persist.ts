import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import { readGitHead } from "../../git/read-session.ts";
import type { RootInput } from "../../file-graph/repo/repo-index.ts";
import {
  readStoredRepoState,
  updateHeadSha,
  type IndexDb,
} from "../../../sqlite/store.ts";
import { computeChangeSet } from "./persist-plan.ts";
import { executePipeline } from "./persist-build.ts";
import { commitToDb } from "./persist-commit.ts";
import type {
  PersistOptions,
  PersistRootResult,
  PreparedRoot,
} from "./persist-types.ts";

export { executePipeline } from "./persist-build.ts";
export { commitToDb } from "./persist-commit.ts";
export { fillVectors } from "./persist-vectors.ts";
export { computeChangeSet, type ChangeSet } from "./persist-plan.ts";

export type {
  PersistOptions,
  PersistRootResult,
  PipelineResult,
  PreparedRoot,
} from "./persist-types.ts";

/** Вычисляет готовые карты, не изменяя базу; координатор вызывает до финальной проверки. */
export async function prepareRootPersistence(
  db: IndexDb,
  repoName: string,
  rootPath: string,
  fileMap: Record<string, Node>,
  durablePrev: unknown,
  root: RootInput,
  factsOverride?: FactsMap,
  options?: PersistOptions,
): Promise<PreparedRoot> {
  const context = options?.context ?? {};

  if (options?.syntax) context.parsed = new Map(Object.entries(options.syntax));

  const change = options?.rebuild
    ? { prev: undefined, plan: null }
    : options?.plan !== undefined
      ? { prev: readStoredRepoState(db, repoName), plan: options.plan }
      : await computeChangeSet(
          db,
          repoName,
          rootPath,
          fileMap,
          root.alias,
          root.sourceRoot,
          root.exposes,
          root.federationName,
          true,
          context,
        );

  const built = await executePipeline(
    db,
    repoName,
    rootPath,
    fileMap,
    durablePrev,
    root,
    change,
    factsOverride,
    { ...options, context, syntax: undefined },
  );

  return { plan: change.plan, built };
}

/** Запись одного корня в уже открытую базу (полный REPLACE или инкремент по хешу). Модель не зовёт. */
export async function persistRoot(
  db: IndexDb,
  repoName: string,
  rootPath: string,
  fileMap: Record<string, Node>,
  durablePrev: unknown,
  root: RootInput,
  pkg?: string,
  factsOverride?: FactsMap,
  options?: PersistOptions,
): Promise<PersistRootResult> {
  if (options?.quiet) {
    options.writeLifecycle?.enterWrite?.();

    try {
      options.onWrite?.("start");

      updateHeadSha(
        db,
        repoName,
        rootPath,
        options.source ? options.source.headSha : readGitHead(rootPath),
      );

      options.onWrite?.("end");
    }

    finally {
      options.writeLifecycle?.leaveWrite?.();
    }

    return { plan: null, factsMap: {} };
  }

  const { plan, built } =
    options?.prepared ??
    (await prepareRootPersistence(
      db,
      repoName,
      rootPath,
      fileMap,
      durablePrev,
      root,
      factsOverride,
      options,
    ));

  commitToDb(
    db,
    repoName,
    rootPath,
    fileMap,
    built,
    pkg,
    plan,
    options?.onWrite,
    root.alias,
    options?.writeLifecycle,
  );

  return { plan, factsMap: built.factsMap };
}
