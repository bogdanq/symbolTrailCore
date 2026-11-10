/** Стабильная очередь файлов и неизменяемые объявления мира. */
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { LibCard } from "../../fact-graph/model/types.ts";
import { libCards } from "../../fact-graph/libraries/cards.ts";
import { copyFact } from "../../fact-graph/builder/cache.ts";
import type { PreparedFactsMaps } from "../../fact-graph/builder/prepare.ts";
import type { SemanticJob } from "./protocol.ts";
import {
  semanticBytes,
  SEMANTIC_PAYLOAD_OVERHEAD_BYTES,
} from "./payload-window.ts";
import { selectJobLibraries } from "./job-libraries.ts";
import { remapFactLibraries } from "./library-remap.ts";
import type { SemanticDescriptor, SemanticTask } from "./task.ts";

export type { SemanticDescriptor, SemanticTask } from "./task.ts";

export { contextOf } from "./job-context.ts";

type JobLibraries = Map<
  number,
  { libs: LibCard[]; libRemap: NonNullable<SemanticJob["libRemap"]> }
>;

function createMaterializer(
  prepared: PreparedFactsMaps,
  libraries: JobLibraries,
) {
  return (task: SemanticTask): SemanticJob => {
    const group = prepared.catalog[task.name]?.[task.fileId];

    if (!group)
      throw new Error(
        `Missing semantic file payload: ${task.name}/${task.fileId}`,
      );

    const selected = libraries.get(task.seq);

    if (!selected)
      throw new Error(`Unknown semantic task sequence: ${task.seq}`);

    const { libs, libRemap } = selected;

    return {
      seq: task.seq,
      name: task.name,
      fileId: task.fileId,
      ...(task.owner ? { owner: task.owner } : {}),
      facts: group.facts,
      imports:
        prepared.importedBySnap.get(task.name)?.get(task.fileId) ?? new Map(),
      libs,
      libRemap,
      resultPatch: true,
      scopes: prepared.scopesBySnap.get(task.name)?.get(task.fileId),
    };
  };
}

export function describeJobs(
  snapshots: RootSnapshot[],
  prepared: PreparedFactsMaps,
): {
  jobs: SemanticDescriptor[];
  materialize(task: SemanticTask): SemanticJob;
} {
  const jobs: SemanticDescriptor[] = [];

  const libraries = new Map<
    number,
    { libs: LibCard[]; libRemap: NonNullable<SemanticJob["libRemap"]> }
  >();

  for (const snapshot of snapshots) {
    const selected = prepared.extractBySnap.get(snapshot.name);
    const factsMap = prepared.catalog[snapshot.name];
    const cards = libCards(factsMap);

    for (const [fileId, group] of Object.entries(factsMap)) {
      if (selected && !selected.has(fileId)) continue;

      const imports = prepared.importedBySnap.get(snapshot.name)?.get(fileId);
      const scopes = prepared.scopesBySnap.get(snapshot.name)?.get(fileId);
      const { libs, libRemap } = selectJobLibraries(group.facts, cards);

      libraries.set(jobs.length, { libs, libRemap });

      jobs.push({
        seq: jobs.length,
        name: snapshot.name,
        fileId,
        weight: Math.max(1, group.facts.length),
        payloadBytes:
          SEMANTIC_PAYLOAD_OVERHEAD_BYTES +
          semanticBytes({
            name: snapshot.name,
            fileId,
            facts: group.facts,
            imports,
            scopes,
            libs,
            libRemap,
            resultPatch: true,
          }),
      });
    }
  }

  jobs.sort(
    (left, right) =>
      left.name.localeCompare(right.name) || left.seq - right.seq,
  );

  return {
    jobs,
    materialize: createMaterializer(prepared, libraries),
  };
}

export function jobsOf(
  snapshots: RootSnapshot[],
  prepared: PreparedFactsMaps,
  copyFacts = true,
): SemanticJob[] {
  const jobs: SemanticJob[] = [];

  for (const snapshot of snapshots) {
    const selected = prepared.extractBySnap.get(snapshot.name);
    const factsMap = prepared.catalog[snapshot.name];
    const cards = libCards(factsMap);

    for (const [fileId, group] of Object.entries(factsMap)) {
      if (selected && !selected.has(fileId)) continue;

      const facts = copyFacts ? group.facts.map(copyFact) : group.facts;
      const { libs, libRemap } = selectJobLibraries(facts, cards);

      remapFactLibraries(
        facts,
        libs,
        libRemap,
      );

      jobs.push({
        seq: jobs.length,
        name: snapshot.name,
        fileId,
        facts,
        imports:
          prepared.importedBySnap.get(snapshot.name)?.get(fileId) ?? new Map(),
        libs,
        scopes: prepared.scopesBySnap.get(snapshot.name)?.get(fileId),
      });
    }
  }

  // Группировка сохраняет локальность контекста, но не ставит барьеров между корнями.
  jobs.sort(
    (left, right) =>
      left.name.localeCompare(right.name) || left.seq - right.seq,
  );

  return jobs;
}
