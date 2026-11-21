/** Корни → подготовка файлов → разбор → связывание общего файлового графа. */
import * as fs from "fs";
import type { LanguagePack } from "../../lang/types.ts";
import { parseFilesSync, parseRepos, type RepoParseInput } from "../parse.ts";
import {
  openIndexRead,
  readSchemaVersion,
  SCHEMA_VERSION,
  type IndexDb,
} from "../../../sqlite/store.ts";
import type { RepoIndex, RepoIndexOptions, RootInput } from "./model.ts";
import { prepareRepoIndex } from "./parse-plan.ts";
import { finishRepoIndex } from "./finish-index.ts";

export { readPkgName } from "./pkg-exports.ts";

export { addCrossRepoEdges, type ResolvedFile } from "./cross-repo.ts";

export type {
  RepoIndex,
  RepoIndexOptions,
  RootInput,
  RootSnapshot,
} from "./model.ts";

export { snapshotName } from "./open-snapshots.ts";

export { wireSnapshots } from "./wire-snapshots.ts";

function openReadDb(dbPath: string | undefined): IndexDb | undefined {
  if (!dbPath || !fs.existsSync(dbPath)) return undefined;

  try {
    const db = openIndexRead(dbPath);

    if (readSchemaVersion(db) !== SCHEMA_VERSION) {
      db.close();

      return undefined;
    }

    return db;
  }

  catch {
    return undefined;
  }
}

export function buildRepoIndex(
  roots: RootInput[],
  createPack: (projectRoot: string) => LanguagePack,
  onParse?: (done: number, total: number) => void,
  options?: RepoIndexOptions,
): RepoIndex {
  const db = openReadDb(options?.dbPath);

  try {
    const work = prepareRepoIndex(
      roots,
      createPack,
      db,
      options?.blame ?? true,
    );

    onParse?.(0, work.total);
    let done = 0;

    for (const [repo, files] of work.files) {
      const start = performance.now();

      work.index.parsed[repo] = parseFilesSync(
        files,
        (local) => onParse?.(done + local, work.total),
        options?.readSource,
      );

      options?.onParseSpan?.(repo, performance.now() - start);
      done += files.length;
    }

    return finishRepoIndex(work, db);
  }

  finally {
    db?.close();
  }
}

export async function buildRepoIndexAsync(
  roots: RootInput[],
  createPack: (projectRoot: string) => LanguagePack,
  onParse?: (done: number, total: number) => void,
  options?: RepoIndexOptions,
): Promise<RepoIndex> {
  const db = openReadDb(options?.dbPath);

  try {
    const work = prepareRepoIndex(
      roots,
      createPack,
      db,
      options?.blame ?? true,
    );

    const tasks: RepoParseInput[] = [];

    for (const [repo, files] of work.files) {
      for (const file of files) {
        tasks.push({ repo, fileId: file.id, absPath: file.absPath });
      }
    }

    onParse?.(0, work.total);

    const parsed = await (options?.parseFiles ?? parseRepos)(
      tasks,
      onParse,
      options?.onParseSpan,
      options?.readSource,
    );

    Object.assign(work.index.parsed, parsed);

    for (const [repo, files] of work.files) {
      if (files.length === 0) options?.onParseSpan?.(repo, 0);
    }

    return finishRepoIndex(work, db);
  }

  finally {
    db?.close();
  }
}
