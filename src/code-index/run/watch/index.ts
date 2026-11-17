import * as path from "node:path";
import {
  collectRun,
  cliIndexOptions,
  type IndexRun,
} from "../../../cli/args.ts";
import { readJson } from "../../../cli/io.ts";
import { INDEX_ROOTS_FILE } from "../storage/index-meta-write.ts";
import {
  createIndexRequest,
  index,
  closeIndexService,
} from "../service/client.ts";
import { catalogVersion } from "../service/catalog-version.ts";
import { discoverRootExposes } from "../pipeline/root-exposes.ts";
import type { WatchKind } from "./classify.ts";
import { createIndexer } from "./indexer.ts";
import { createBuildQueue } from "./queue.ts";
import { createSourceWatch } from "./sources.ts";

const STOP_TIMEOUT_MS = 5000;

function indexRunKey(run: IndexRun): string {
  return JSON.stringify(run);
}

class WatchIndexController {
  private run = collectRun();
  private stopping = false;
  private needsRebuild = false;
  private readonly catalog = path.resolve(INDEX_ROOTS_FILE);
  private readonly indexer = createIndexer({ settings: cliIndexOptions() });
  private readonly publication = new AbortController();

  private readonly queue = createBuildQueue(
    (changes) => this.build(changes),
    this.reportError,
  );

  private readonly sources = createSourceWatch(
    this.catalog,
    (file, kind) => this.onSource(file, kind),
    (error) => {
      this.reportError(error);
      this.queue.add("watch subscriptions need recovery");
    },
  );

  private reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[watch] error:", message);
  }

  private onSource(file: string, kind: WatchKind): void {
    if (this.stopping) return;

    if (kind === "catalog" || kind === "unknown") {
      try {
        const next = collectRun();

        if (indexRunKey(next) !== indexRunKey(this.run)) {
          this.needsRebuild = true;
          this.run = next;
          this.sources.refresh(next);
          this.queue.add(file);
        }

        else if (kind === "unknown") this.queue.add(file);

        else if (file !== this.catalog) this.sources.refresh(this.run);
      }

      catch (error: unknown) {
        this.reportError(error);
        this.queue.add(file);
      }

      return;
    }

    // Exports пакета влияют на соседние корни; tsconfig проверяется отдельно каждым снимком.
    if (kind === "resolution" && path.basename(file) === "package.json")
      this.needsRebuild = true;

    this.queue.add(file);
  }

  private async build(changes: readonly string[]): Promise<void> {
    const selected = collectRun();
    this.run = selected;
    this.sources.refresh(selected);
    await new Promise<void>((resolve) => setImmediate(resolve));
    this.sources.check();

    if (this.stopping) return;

    const rebuild = this.needsRebuild;
    const preview = changes.slice(0, 3).join(", ");

    const indexed: IndexRun = {
      ...selected,
      roots: discoverRootExposes(
        selected.roots,
        readJson(this.catalog),
        selected.world,
      ),
    };

    this.needsRebuild = false;

    console.error(
      `[watch] build ${selected.world} (${changes.length} pending): ${preview}`,
    );

    try {
      await this.indexer.run(
        indexed,
        rebuild,
        changes.filter(path.isAbsolute),
        () => this.stopping,
      );
    }

    catch (error: unknown) {
      this.needsRebuild ||= rebuild;
      throw error;
    }

    if (this.stopping) return;

    this.sources.check();
    await this.publish(indexed, selected);

    if (this.stopping) return;

    console.error(`[watch] ready ${selected.world}`);
  }

  private async publish(indexed: IndexRun, selected: IndexRun): Promise<void> {
    const expectedCatalog = catalogVersion(process.cwd());
    const current = collectRun();

    if (
      indexRunKey(current) !== indexRunKey(selected) ||
      expectedCatalog !== catalogVersion(process.cwd())
    ) {
      this.run = current;
      this.sources.refresh(current);
      this.queue.add("roots changed during build");

      return;
    }

    try {
      await index(
        createIndexRequest(
          indexed.roots,
          indexed.world,
          { publicationOnly: true, expectedCatalog, ...cliIndexOptions() },
        ),
        { signal: this.publication.signal },
      );
    }

    catch (error) {
      if (this.stopping) return;

      throw error;
    }

    this.run = collectRun();
    this.sources.refresh(this.run);
  }

  private async stop(signal: NodeJS.Signals): Promise<void> {
    if (this.stopping) return;

    this.stopping = true;
    this.publication.abort();
    this.sources.close();
    const cancelKill = this.indexer.stop(STOP_TIMEOUT_MS);
    await this.queue.close();
    await closeIndexService();
    cancelKill();
    process.exitCode = signal === "SIGINT" ? 130 : 143;
  }

  start(): void {
    process.once("SIGINT", () => {
      void this.stop("SIGINT");
    });

    process.once("SIGTERM", () => {
      void this.stop("SIGTERM");
    });

    this.sources.refresh(this.run);
    this.queue.add("initial");
    this.queue.flush();
  }
}

/** Последовательно запускает индексатор для выбранного набора корней. */
export function watchIndex(): void {
  new WatchIndexController().start();
}
