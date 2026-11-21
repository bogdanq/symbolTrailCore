/** Один координатор записи готовых результатов всех стадий, отчёта и векторов. */
import type { WriteLifecycle } from "./write-lifecycle.ts";
import { logEvent } from "../../../cli/log.ts";
import {
  IndexProgress,
  type PhaseDurations,
} from "../storage/index-progress.ts";
import {
  countRepoRows,
  readFactsMap,
  readRepo,
  withRepoWriteBatch,
  type IndexDb,
} from "../../../sqlite/store.ts";
import { fillVectors, persistRoot, type PersistRootResult } from "./persist.ts";
import type { WriteItem, VectorRepo, LoopState } from "./write-types.ts";
import { finishReport } from "./report.ts";

export type { WriteItem } from "./write-types.ts";

function countRepo(
  db: IndexDb,
  item: WriteItem,
  saved: PersistRootResult,
): { files: number; facts: number; edges: number } {
  if (item.quiet || saved.plan != null) return countRepoRows(db, item.name);

  let facts = 0;
  let edges = 0;

  for (const group of Object.values(saved.factsMap))
    facts += group.facts.length;

  for (const node of Object.values(item.fileMap)) edges += node.out.length;

  return { files: Object.keys(item.fileMap).length, facts, edges };
}

/** Строка векторизации: обычный корень берёт свежие факты, quiet — читает их из базы. */
function vectorRepo(
  db: IndexDb,
  item: WriteItem,
  saved: PersistRootResult,
): VectorRepo | null {
  if (!item.quiet) {
    return {
      name: item.name,
      fileMap: item.fileMap,
      factsMap:
        saved.plan == null ? saved.factsMap : readFactsMap(db, item.name),
    };
  }

  const stored = readRepo(db, item.name);

  if (!stored) return null;

  return {
    name: item.name,
    fileMap: stored.fileMap,
    factsMap: stored.factsMap,
  };
}

/**
 * Общий цикл: `write` пишет один корень и копит счётчики, `finish` печатает отчёт и векторизует.
 * `total` — число корней, против которого растёт прогресс write. `durablePrev` — прошлый индекс (issue в persist).
 */
class WriteLoop {
  private readonly state: LoopState = {
    files: 0,
    facts: 0,
    edges: 0,
    sqliteMs: 0,
    writtenN: 0,
    vectorRepos: [],
  };

  constructor(
    private readonly db: IndexDb,
    private readonly durablePrev: unknown,
    private readonly progress: IndexProgress,
    private readonly total: number,
    private readonly vectors: boolean,
    private readonly rebuild: boolean,
    private readonly lifecycle?: WriteLifecycle,
  ) {
    progress.set(
      "write",
      0,
      this.total,
    );
  }

  async write(item: WriteItem): Promise<void> {
    this.lifecycle?.checkpoint?.();
    let sqliteStart = 0;
    const prepared = item.staged?.load() ?? item.prepared;

    const saved = await persistRoot(
      this.db,
      item.name,
      item.path,
      item.fileMap,
      this.durablePrev,
      item.root,
      item.pkg,
      item.factsMap,
      {
        context: item.context,
        writeLifecycle: this.lifecycle,
        ...(item.source ? { source: item.source } : {}),
        ...(prepared ? { prepared } : {}),
        ...(item.configuration ? { configuration: item.configuration } : {}),
        ...(item.syntax ? { syntax: item.syntax } : {}),
        ...(this.rebuild ? { rebuild: true } : {}),
        ...(item.git ? { git: item.git } : {}),
        ...(item.quiet ? { quiet: true } : {}),
        ...(item.plan !== undefined ? { plan: item.plan } : {}),
        ...(item.onBlame ? { onBlame: item.onBlame } : {}),
        ...(item.onBlameSpan ? { onBlameSpan: item.onBlameSpan } : {}),
        onWrite: (phase) => {
          if (item.quiet) return;

          if (phase === "start") {
            sqliteStart = performance.now();

            return;
          }

          this.state.sqliteMs += performance.now() - sqliteStart;
          this.state.writtenN += 1;

          this.progress.set(
            "write",
            this.state.writtenN,
            this.total,
          );
        },
      },
    );

    if (this.vectors) {
      const repo = vectorRepo(
        this.db,
        item,
        saved,
      );

      if (repo) this.state.vectorRepos.push(repo);
    }

    const counts = countRepo(
      this.db,
      item,
      saved,
    );

    this.state.files += counts.files;
    this.state.facts += counts.facts;
    this.state.edges += counts.edges;
  }

  async finish(
    phases: { name: string; phases: PhaseDurations }[],
  ): Promise<void> {
    finishReport(this.progress, {
      files: this.state.files,
      facts: this.state.facts,
      edges: this.state.edges,
      phases,
      sqliteMs: this.state.sqliteMs,
    });

    if (!this.vectors) return;

    logEvent("vectors start");
    let count = 0;

    for (const repo of this.state.vectorRepos) {
      count += await fillVectors(
        this.db,
        repo.name,
        repo.fileMap,
        repo.factsMap,
        this.lifecycle,
      );
    }

    logEvent("vectors", { vectors: count });
  }

  async batch(run: () => Promise<void>, fullRebuild = false): Promise<void> {
    if (fullRebuild) this.lifecycle?.enterWrite?.();

    try {
      await withRepoWriteBatch(
        this.db,
        run,
        (ms) => {
          this.state.sqliteMs += ms;
        },
        { fullRebuild },
      );
    }

    finally {
      if (fullRebuild) this.lifecycle?.leaveWrite?.();
    }
  }
}

export function createWriteLoop(
  db: IndexDb,
  durablePrev: unknown,
  progress: IndexProgress,
  total: number,
  vectors: boolean,
  rebuild = false,
  lifecycle?: WriteLifecycle,
): {
  write: (item: WriteItem) => Promise<void>;
  batch: (run: () => Promise<void>, fullRebuild?: boolean) => Promise<void>;
  finish: (phases: { name: string; phases: PhaseDurations }[]) => Promise<void>;
} {
  const loop = new WriteLoop(
    db,
    durablePrev,
    progress,
    total,
    vectors,
    rebuild,
    lifecycle,
  );

  return {
    write: (item) => loop.write(item),
    batch: (run, fullRebuild) => loop.batch(run, fullRebuild),
    finish: (phases) => loop.finish(phases),
  };
}
