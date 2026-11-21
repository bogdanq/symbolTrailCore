import type { Snapshot } from "../../../ts-runtime/sync.ts";
import type { FileSystem } from "../../../ts-runtime/fs.ts";
import type { ProgramMemoryStatistics } from "../../../ts-runtime/session/api.ts";
import { BoundedSourceCache } from "../../../ts-runtime/session/source-cache.ts";
import { normPath } from "../../resolution/paths.ts";
import { appendSemanticCleanupError } from "../errors.ts";
import type { TscWorld } from "../world.ts";
import { sessionMemory, addApiStatistics } from "./statistics.ts";
import {
  createSessionEntry,
  type Entry,
  type SessionStatistics,
  type TscProjectScope,
} from "./entry.ts";

export class PersistentTscSessions {
  private readonly entries = new Map<string, Entry>();
  private readonly sourceCache = new BoundedSourceCache();
  private layout: string | undefined;
  private compatibility: string | undefined;
  private version: string | undefined;
  private retain = true;
  private trackDependencies = true;

  private readonly counters: SessionStatistics = {
    apisCreated: 0,
    apisReused: 0,
    astCreated: 0,
    astReused: 0,
    programsCreated: 0,
    programsReused: 0,
    invalidations: 0,
    retainedApis: 0,
  };

  constructor(private readonly maxEntries = 1) {}

  get statistics(): SessionStatistics {
    const result = { ...this.counters, retainedApis: this.entries.size };

    for (const entry of this.entries.values())
      addApiStatistics(result, entry.api);

    return result;
  }

  get dependencyReadCount(): number {
    let count = 0;

    for (const entry of this.entries.values())
      count += entry.api.dependencyReadCount;

    return count;
  }

  get memoryStatistics(): ProgramMemoryStatistics {
    return sessionMemory(this.entries.values());
  }

  configure(
    compatibility: string,
    version?: string,
    retain = true,
    trackDependencies = retain,
  ): void {
    if (
      (this.compatibility !== undefined &&
        this.compatibility !== compatibility) ||
      this.retain !== retain ||
      this.trackDependencies !== trackDependencies
    ) {
      this.counters.invalidations += this.entries.size;
      this.close();
    }

    this.compatibility = compatibility;
    this.version = version;
    this.retain = retain;
    this.trackDependencies = trackDependencies;
  }

  refreshFileSystem(fs: FileSystem): void {
    for (const entry of this.entries.values()) entry.delegate = fs;
  }

  close(): void {
    try {
      this.closeEntries();
    }

    finally {
      this.sourceCache.clear();
    }
  }

  private closeEntries(): void {
    let failure: { error: unknown } | undefined;

    for (const [root, entry] of [...this.entries]) {
      try {
        this.remove(root, entry);
      }

      catch (error) {
        failure = {
          error: failure
            ? appendSemanticCleanupError(failure.error, error)
            : error,
        };
      }
    }

    this.layout = undefined;

    if (failure) throw failure.error;
  }

  open(root: string, world?: TscWorld, scope?: TscProjectScope) {
    root = scope?.key ?? root;
    const layout = scope?.key ?? world?.persistentLayout ?? root;

    if (this.layout !== undefined && this.layout !== layout) {
      this.counters.invalidations += this.entries.size;
      this.closeEntries();
    }

    this.layout = layout;
    let entry = this.entries.get(root);

    if (entry?.active)
      throw new Error(`Persistent TS session is already active: ${root}`);

    if (entry && !scope) {
      entry.delegate = world?.fs;

      const indexed = (file: string) =>
        world?.files.has(normPath(world.physicalPath(file))) ?? false;

      if (!entry.api.dependenciesUnchanged(indexed)) {
        this.counters.invalidations += 1;
        this.remove(root, entry);
        entry = undefined;
      }
    }

    if (!entry) {
      while (this.entries.size >= this.maxEntries) {
        const oldest = this.entries.entries().next().value;

        if (!oldest) break;

        if (oldest[1].active)
          throw new Error("Cannot evict an active TS session");

        this.remove(...oldest);
      }

      entry = createSessionEntry(
        scope?.cwd ?? root,
        world?.fs,
        scope?.configFile,
        this.trackDependencies,
        this.sourceCache,
      );

      this.counters.apisCreated += 1;

      this.entries.set(root, entry);
    }

    else this.counters.apisReused += 1;

    entry.delegate = world?.fs;

    return this.lease(
      root,
      entry,
      scope,
    );
  }

  private lease(root: string, selected: Entry, scope?: TscProjectScope) {
    selected.active = true;

    return {
      api: selected.api,
      update: (openFiles: readonly string[]): Snapshot => {
        const previous = selected.snapshot;

        const snapshot = selected.api.updateSnapshot({
          openFiles,
          reuse:
            scope !== undefined ||
            (this.version !== undefined && selected.version === this.version),
          reuseWithoutDependencies:
            !this.trackDependencies &&
            this.version !== undefined &&
            selected.version === this.version,
        });

        selected.snapshot = snapshot;
        selected.version = this.version;

        if (previous !== snapshot) previous?.dispose();

        return snapshot;
      },
      release: () => {
        selected.active = false;

        if (!this.retain) this.remove(root, selected);
      },
      invalidate: () => {
        this.counters.invalidations += 1;
        this.remove(root, selected);
      },
    };
  }

  private remove(root: string, entry: Entry): void {
    if (this.entries.get(root) !== entry) return;

    this.entries.delete(root);
    entry.active = false;
    addApiStatistics(this.counters, entry.api);

    try {
      entry.snapshot?.dispose();
    }

    finally {
      entry.api.close();
    }
  }
}
