import * as path from "node:path";
import type { IndexRun } from "../../../cli/args.ts";
import { resolutionConfigFiles } from "../../file-graph/path-aliases.ts";
import { indexExclusions } from "../../file-graph/index-path.ts";
import { classifyWatchEvent, type WatchKind } from "./classify.ts";
import { collectWatchDirectories } from "./directories.ts";
import { openDirectoryWatch } from "./directory-watch.ts";

type Subscription = {
  key: string;
  watcher: ReturnType<typeof openDirectoryWatch>;
};

class SourceWatch {
  private subscriptions = new Map<string, Subscription>();
  private scope: Parameters<typeof classifyWatchEvent>[2] | undefined;
  private failure: unknown;

  constructor(
    private readonly catalogFile: string,
    private readonly changed: (file: string, kind: WatchKind) => void,
    private readonly failed: (error: unknown) => void,
  ) {}

  private reportFailure(error: unknown): void {
    this.failure = error;
    this.failed(error);
  }

  private onEvent(file: string): void {
    if (!this.scope) return;

    try {
      const notices = classifyWatchEvent(
        path.dirname(file),
        path.basename(file),
        this.scope,
      );

      for (const notice of notices) this.changed(notice.file, notice.kind);
    }

    catch (error: unknown) {
      this.reportFailure(error);
    }
  }

  refresh(run: IndexRun): void {
    const roots = run.roots.map((root) => ({
      path: path.resolve(root.path),
      exclusions: indexExclusions(root.exclude),
    }));

    const rootPaths = new Set(roots.map((root) => root.path));

    const configs = new Set(
      [...rootPaths].flatMap((root) => resolutionConfigFiles(root)),
    );

    const directories = collectWatchDirectories(
      roots,
      configs,
      this.catalogFile,
    );

    const next = this.subscribe(directories);
    this.scope = { catalog: this.catalogFile, roots, configs };
    this.failure = undefined;

    for (const [directory, subscription] of this.subscriptions) {
      if (next.get(directory) !== subscription) subscription.watcher.close();
    }

    this.subscriptions = next;
  }

  private subscribe(directories: ReturnType<typeof collectWatchDirectories>) {
    const next = new Map<string, Subscription>();
    const opened: ReturnType<typeof openDirectoryWatch>[] = [];

    try {
      for (const [directory, planned] of directories) {
        const previous = this.subscriptions.get(directory);

        if (this.failure === undefined && previous?.key === planned.key) {
          next.set(directory, previous);
          continue;
        }

        const watcher = openDirectoryWatch(
          directory,
          planned.ignored,
          (file) => this.onEvent(file),
          (error) => this.reportFailure(error),
        );

        opened.push(watcher);
        next.set(directory, { key: planned.key, watcher });
      }
    }

    catch (error: unknown) {
      for (const watcher of opened) watcher.close();

      throw error;
    }

    return next;
  }

  check(): void {
    if (this.failure !== undefined) throw this.failure;
  }

  close(): void {
    this.scope = undefined;

    for (const { watcher } of this.subscriptions.values()) watcher.close();

    this.subscriptions.clear();
  }
}

/** Один владелец долгоживущих подписок; сборки переиспользуют прежние области. */
export function createSourceWatch(
  catalog: string,
  changed: (file: string, kind: WatchKind) => void,
  failed: (error: unknown) => void,
) {
  const watcher = new SourceWatch(
    path.resolve(catalog),
    changed,
    failed,
  );

  return {
    refresh: (run: IndexRun) => watcher.refresh(run),
    check: () => watcher.check(),
    close: () => watcher.close(),
  };
}
