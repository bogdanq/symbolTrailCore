/** Единственная запись готовых результатов стадий в SQLite, отчёт и векторизация. */
import { logOutput } from "../../../cli/output.ts";
import type { IndexProgress } from "../storage/index-progress.ts";
import type { PreparedIndex } from "./input.ts";
import type { StageResults } from "./stages/types.ts";
import { publicationItem, publicationPhases } from "./publication.ts";
import { createWriteLoop, type WriteItem } from "./write-loop.ts";
import { openIndexDb, closeIndexDb, pruneUnselectedRepos } from "./write-db.ts";
import { publicationSources } from "./source-snapshot.ts";
import { prepareRootPersistence } from "./persist.ts";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import { openIndexRead } from "../../../sqlite/store.ts";
import { PublicationStage } from "./publication-stage.ts";
import type { WriteLifecycle } from "./write-lifecycle.ts";

type WriteOptions = PreparedIndex & {
  writeLifecycle?: WriteLifecycle;
  progress: IndexProgress;
  rebuild?: boolean;
  pruneRepos?: boolean;
  vectors?: boolean;
  signal?: AbortSignal;
  publication?: readonly WriteItem[];
};

/** Все производные карты подготовлены и сняты в staging до разрешения на запись. */
export async function prepareIndexPublication(
  results: StageResults,
  input: PreparedIndex,
  options: { rebuild?: boolean; signal?: AbortSignal } = {},
): Promise<readonly WriteItem[]> {
  const items: WriteItem[] = [];
  const db = openIndexRead(input.dbPath);
  const stage = new PublicationStage();

  const stageRoots =
    results.parsed.index.snapshots.filter(
      (snapshot) => !results.parsed.index.quiet[snapshot.name],
    ).length > 1;

  try {
    for (const snapshot of results.parsed.index.snapshots) {
      options.signal?.throwIfAborted();

      const item = await preparePublicationItem(snapshot, {
        results,
        input,
        options,
        db,
        stage,
        stageRoots,
      });

      items.push(item);
    }
  }

  catch (error) {
    stage.dispose();

    throw error;
  }

  finally {
    db.close();
  }

  return items;
}

export function disposePublication(items: readonly WriteItem[]): void {
  for (const item of items) item.staged?.dispose();
}

export async function writeIndex(
  results: StageResults,
  options: WriteOptions,
): Promise<void> {
  const { dbPath, progress, durablePrev } = options;

  const publication =
    options.publication ??
    (await prepareIndexPublication(
      results,
      options,
      options,
    ));

  const started = performance.now();
  let writesMs = 0;
  let batchMs = 0;
  let finishMs = 0;
  let db: ReturnType<typeof openIndexDb> | undefined;

  try {
    db = openIndexDb(dbPath, options.writeLifecycle);

    const loop = createWriteLoop(
      db,
      durablePrev,
      progress,
      results.resolved.changedRoots,
      options.vectors ?? false,
      options.rebuild,
      options.writeLifecycle,
    );

    const batchStarted = performance.now();

    writesMs = await writePublication(
      loop,
      publication,
      options.signal,
    );

    batchMs = performance.now() - batchStarted;
    const finishStarted = performance.now();

    await loop.finish(publicationPhases(results));

    finishMs = performance.now() - finishStarted;

    if (options.pruneRepos !== false) pruneUnselectedRepos(db, options.indexed);
  }

  finally {
    if (db) closeIndexDb(db, options.writeLifecycle);

    disposePublication(publication);
  }

  if (process.env.FILEGRAPH_PROFILE === "1") {
    logOutput(
      "profile publish",
      JSON.stringify({
        wallMs: performance.now() - started,
        writesMs,
        batchMs,
        finishMs,
      }),
    );
  }
}

async function preparePublicationItem(
  snapshot: RootSnapshot,
  context: {
    results: StageResults;
    input: PreparedIndex;
    options: { rebuild?: boolean };
    db: ReturnType<typeof openIndexRead>;
    stage: PublicationStage;
    stageRoots: boolean;
  },
): Promise<WriteItem> {
  const { results, input, options, db, stage, stageRoots } = context;

  const item = publicationItem(
    snapshot,
    results,
    input,
  );

  const sources = publicationSources(
    snapshot,
    input.sourceHeads.get(snapshot.name) ?? null,
    db,
  );

  item.source = sources.source;

  if (!item.quiet) {
    item.prepared = await prepareRootPersistence(
      db,
      item.name,
      item.path,
      item.fileMap,
      input.durablePrev,
      item.root,
      item.factsMap,
      {
        source: item.source,
        context: snapshot.context,
        readSource: sources.readSource,
        configuration: item.configuration,
        plan: item.plan,
        git: item.git,
        rebuild: options.rebuild,
        releaseSyntax: () => results.parsed.index.parsed[item.name]?.clear(),
      },
    );

    sources.captureStamps(item.prepared.plan?.stamps ?? []);
    item.plan = item.prepared.plan;

    if (stageRoots) {
      item.staged = stage.put(item.prepared);
      delete item.prepared;
    }

    item.factsMap = {};
    delete item.git;
    delete results.resolved.factsByRepo[item.name];
    delete results.resolved.contextDeclarations?.[item.name];
    results.git.collected.delete(item.name);
  }

  return item;
}

async function writePublication(
  loop: ReturnType<typeof createWriteLoop>,
  publication: readonly WriteItem[],
  signal?: AbortSignal,
): Promise<number> {
  let writesMs = 0;

  const fullRebuild =
    publication.length > 0 &&
    publication.every(
      (item) =>
        !item.quiet &&
        (item.prepared ? item.prepared.plan : item.plan) === null,
    );

  await loop.batch(async () => {
    for (const item of publication) {
      signal?.throwIfAborted();
      const writeStarted = performance.now();

      try {
        await loop.write(item);
      }

      finally {
        item.staged?.dispose();
      }

      writesMs += performance.now() - writeStarted;
    }
  }, fullRebuild);

  return writesMs;
}
