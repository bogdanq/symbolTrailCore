/** Подготовка входов запуска и сохранение каталога уже опубликованного индекса. */
import * as fs from "node:fs";
import * as path from "node:path";
import { indexCatalogPath } from "../../../index-home.ts";
import { readJson, writeJson } from "../../../cli/io.ts";
import { logEvent } from "../../../cli/log.ts";
import {
  snapshotName,
  type RootInput,
} from "../../file-graph/repo/repo-index.ts";
import { indexDbPath, invalidateSourceStamps } from "../../../sqlite/store.ts";
import type { IndexProgress } from "../storage/index-progress.ts";
import { writeWorld, type DurableRoot } from "../storage/index-meta-write.ts";
import { discoverRootExposes } from "./root-exposes.ts";
import { openIndexDb, closeIndexDb } from "./write-db.ts";
import { readGitHead } from "../../git/read-session.ts";
import type { WriteLifecycle } from "./write-lifecycle.ts";

export type IndexOptions = {
  writeLifecycle?: WriteLifecycle;
  /** Рабочий каталог клиента; общий сервис не меняет process.cwd(). */
  cwd?: string;
  dataDir?: string;
  vectors?: boolean;
  /** Watch подтверждает состав после проверки актуального каталога. */
  publicationOnly?: boolean;
  expectedCatalog?: string;
  /** Локальные управляющие функции исполнителя; в клиентский протокол не входят. */
  signal?: AbortSignal;
  beforePublish?: () => Promise<void>;
  writeCatalog?: boolean;
  rebuild?: boolean;
  changedPaths?: readonly string[];
  /** Watcher откладывает очистку до сверки актуального каталога. */
  pruneRepos?: boolean;
  /** Git blame включается явно; CLI использует флаг --blame. */
  blame?: boolean;
};

export type PreparedIndex = {
  indexed: RootInput[];
  rootsByPath: ReadonlyMap<string, RootInput>;
  durablePrev: unknown;
  dbPath: string;
  catalogPath: string;
  sourceHeads: ReadonlyMap<string, string | null>;
};

export function prepareIndex(
  roots: RootInput[],
  world: string,
  options: IndexOptions,
  progress: IndexProgress,
): PreparedIndex {
  if (roots.length === 0) throw new Error("filegraph: no root");

  const cwd = options.cwd ?? process.cwd();
  const catalogPath = indexCatalogPath(cwd, options.dataDir);
  const durablePrev = readJson(catalogPath);

  const indexed = discoverRootExposes(
    roots,
    durablePrev,
    world,
  );

  const rootsByPath = new Map<string, RootInput>();
  const sourceHeads = new Map<string, string | null>();

  for (const root of indexed) {
    const absolute = path.resolve(root.path);

    if (!rootsByPath.has(absolute)) rootsByPath.set(absolute, root);

    sourceHeads.set(snapshotName(root), readGitHead(absolute));
  }

  const dbPath = indexDbPath(
    world,
    cwd,
    options.dataDir,
  );

  invalidateChangedStamps(dbPath, options);

  logEvent("index start");

  progress.set(
    "scan",
    0,
    indexed.length,
  );

  for (let index = 0; index < indexed.length; index++) {
    progress.set(
      "scan",
      index + 1,
      indexed.length,
    );
  }

  const initialized = openIndexDb(dbPath, options.writeLifecycle);
  closeIndexDb(initialized, options.writeLifecycle);

  return {
    indexed,
    rootsByPath,
    durablePrev,
    dbPath,
    catalogPath,
    sourceHeads,
  };
}

export function writeIndexCatalog(input: PreparedIndex, world: string): void {
  const roots = input.indexed.map((item): DurableRoot => {
    const row: DurableRoot = { name: snapshotName(item), path: item.path };

    if (item.exclude !== undefined) row.exclude = item.exclude;

    if (item.alias) row.alias = item.alias;

    if (item.sourceRoot) row.sourceRoot = item.sourceRoot;

    if (item.exposes !== undefined) row.exposes = item.exposes;

    if (item.federationName) row.federationName = item.federationName;

    if (item.issue) row.issue = item.issue;

    return row;
  });

  writeJson(
    input.catalogPath,
    writeWorld(input.durablePrev, { root: world, roots }),
  );
}

function invalidateChangedStamps(dbPath: string, options: IndexOptions): void {
  if (
    !options.rebuild &&
    options.changedPaths?.length &&
    fs.existsSync(dbPath)
  ) {
    const db = openIndexDb(dbPath, options.writeLifecycle);

    try {
      invalidateSourceStamps(db, options.changedPaths);
    }

    finally {
      closeIndexDb(db, options.writeLifecycle);
    }
  }
}
