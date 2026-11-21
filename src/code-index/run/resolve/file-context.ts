/** Один активный корень исполнителя с ленивой и переиспользуемой TS-сессией. */
import { createTscWorld } from "../../fact-graph/semantic/world.ts";
import { createSemanticContext } from "../../fact-graph/semantic/stamp.ts";
import { stampOneSnapshot } from "../../fact-graph/builder/snapshot.ts";
import { bindLibCards, libCards } from "../../fact-graph/libraries/cards.ts";
import { closeAfterSemanticFailure } from "../../fact-graph/semantic/errors.ts";
import { LocalFactIndexes } from "../../fact-graph/resolution/fact-index.ts";
import { openSharedFileSystem } from "../../ts-runtime/shared-files.ts";
import {
  captureFactState,
  createFactsPatch,
  remapJobLibraries,
} from "./fact-patch.ts";
import type { TscWorld } from "../../fact-graph/semantic/world.ts";
import type {
  SemanticContext,
  SemanticJob,
  SemanticResult,
} from "./protocol.ts";

import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { FactsMap } from "../../fact-graph/model/types.ts";

type ResolverOptions = {
  context: SemanticContext;
  onTypes: (name: string) => void;
  onContext?: (name: string, phase: "open" | "close") => void;
  onNativeSession?: (name: string, milliseconds: number) => void;
  onWorld?: (world: TscWorld) => void;
};

type ActiveContext = {
  name: string;
  owner?: string;
  semantic: ReturnType<typeof createSemanticContext>;
};

function freezeDeclarations(context: SemanticContext): void {
  for (const files of Object.values(context.declarations)) {
    for (const group of Object.values(files)) {
      for (const fact of group.facts) Object.freeze(fact);

      Object.freeze(group.facts);
      Object.freeze(group);
    }

    Object.freeze(files);
  }

  Object.freeze(context.declarations);
}

class FileResolver {
  private readonly catalog: Record<string, FactsMap>;
  private readonly world: TscWorld;
  private readonly localIndexes = new LocalFactIndexes();
  private readonly snapshots: Map<string, RootSnapshot>;
  private readonly fileMaps: Map<string, RootSnapshot["fileMap"]>;
  private active: ActiveContext | undefined;

  constructor(private readonly options: ResolverOptions) {
    const { context, onWorld } = options;
    freezeDeclarations(context);
    this.catalog = { ...context.declarations };

    this.world = createTscWorld(
      context.snapshots,
      this.catalog,
      context.sharedFiles
        ? openSharedFileSystem(context.sharedFiles)
        : undefined,
      context.writeSites,
    );

    onWorld?.(this.world);

    this.snapshots = new Map(
      context.snapshots.map((snapshot) => [snapshot.name, snapshot]),
    );

    this.fileMaps = new Map(
      context.snapshots.map((snapshot) => [snapshot.name, snapshot.fileMap]),
    );
  }

  close(): void {
    const previous = this.active;

    if (!previous) return;

    this.active = undefined;
    previous.semantic.close();

    this.catalog[previous.name] =
      this.options.context.declarations[previous.name];

    this.options.onContext?.(previous.name, "close");
  }

  private open(job: SemanticJob, snapshot: RootSnapshot): ActiveContext {
    if (this.active?.name === job.name && this.active.owner === job.owner)
      return this.active;

    this.close();
    const { context, onNativeSession } = this.options;
    this.catalog[job.name] = { ...context.declarations[job.name] };
    const project = job.owner ? context.projects?.[job.owner] : undefined;

    this.active = {
      name: job.name,
      owner: job.owner,
      semantic: createSemanticContext(
        snapshot.fileMap,
        this.world,
        true,
        onNativeSession
          ? (milliseconds) => onNativeSession(job.name, milliseconds)
          : undefined,
        context.writeSites,
        project && job.owner
          ? {
              key: job.owner,
              cwd: project.cwd,
              configFile: project.configFile,
              openFiles: project.files,
            }
          : undefined,
      ),
    };

    this.options.onContext?.(job.name, "open");

    return this.active;
  }

  private stamp(
    job: SemanticJob,
    snapshot: RootSnapshot,
    active: ActiveContext,
  ): void {
    stampOneSnapshot(
      snapshot.fileMap,
      this.catalog[job.name],
      new Map([[job.fileId, job.imports]]),
      {
        extractOnly: new Set([job.fileId]),
        catalog: this.catalog,
        currentRepo: job.name,
        world: this.world,
        fileMaps: this.fileMaps,
        semanticContext: active.semantic,
        localIndexes: this.localIndexes,
        scopesByFile: job.scopes
          ? new Map([[job.fileId, job.scopes]])
          : undefined,
        onTypes: (phase) => {
          if (phase === "start") this.options.onTypes(job.name);
        },
      },
    );
  }

  resolveFile(job: SemanticJob): SemanticResult {
    const snapshot = this.snapshots.get(job.name);

    if (!snapshot?.fileMap[job.fileId]) {
      this.close();

      throw new Error(`Unknown semantic file: ${job.name}/${job.fileId}`);
    }

    const active = this.open(job, snapshot);
    const factsMap = this.catalog[job.name];
    const declaration = factsMap[job.fileId];
    const before = job.resultPatch ? captureFactState(job.facts) : undefined;
    const started = performance.now();

    try {
      remapJobLibraries(job);
      factsMap[job.fileId] = { facts: job.facts };
      bindLibCards(factsMap, job.libs);

      this.stamp(
        job,
        snapshot,
        active,
      );

      return {
        seq: job.seq,
        ...(before
          ? { patch: createFactsPatch(job.facts, before) }
          : { facts: job.facts }),
        libs: libCards(factsMap),
        elapsedMs: performance.now() - started,
      };
    }

    catch (error) {
      throw closeAfterSemanticFailure(error, () => this.close());
    }

    finally {
      factsMap[job.fileId] = declaration;
    }
  }
}

export function createFileResolver(
  context: SemanticContext,
  onTypes: (name: string) => void,
  onContext?: ResolverOptions["onContext"],
  onNativeSession?: ResolverOptions["onNativeSession"],
  onWorld?: ResolverOptions["onWorld"],
) {
  const resolver = new FileResolver({
    context,
    onTypes,
    onContext,
    onNativeSession,
    onWorld,
  });

  return {
    resolveFile: resolver.resolveFile.bind(resolver),
    close: resolver.close.bind(resolver),
  };
}
