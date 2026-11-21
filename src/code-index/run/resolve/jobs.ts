/** Стабильная очередь файлов без копирования фактов до начала разрешения. */
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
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
import { consumePayloadSize } from "../transport/payload-size-cache.ts";
import { createMaterializer, type JobLibraries } from "./jobs/materialize.ts";
import { compareJobs, selectedFiles } from "./jobs/selection.ts";

export type { SemanticDescriptor, SemanticTask } from "./task.ts";

export { contextOf } from "./job-context.ts";

type JobPayload = Omit<SemanticJob, "seq" | "imports"> & {
  imports?: SemanticJob["imports"];
};

function consumeJobPayloadBytes(payload: JobPayload): number {
  const { facts, scopes, ...metadata } = payload;

  return (
    SEMANTIC_PAYLOAD_OVERHEAD_BYTES +
    semanticBytes(metadata) +
    semanticBytes("facts") +
    consumePayloadSize(facts) +
    semanticBytes("scopes") +
    consumePayloadSize(scopes)
  );
}

export function describeJobs(
  snapshots: RootSnapshot[],
  prepared: PreparedFactsMaps,
): {
  jobs: SemanticDescriptor[];
  materialize(task: SemanticTask): SemanticJob;
} {
  const jobs: SemanticDescriptor[] = [];
  const libraries: JobLibraries = new Map();

  for (const file of selectedFiles(snapshots, prepared)) {
    const { name, fileId, facts, cards, imports, scopes } = file;
    const { libs, libRemap } = selectJobLibraries(facts, cards);
    libraries.set(jobs.length, { libs, libRemap });

    jobs.push({
      seq: jobs.length,
      name,
      fileId,
      weight: Math.max(1, facts.length),
      payloadBytes: consumeJobPayloadBytes({
        name,
        fileId,
        facts,
        imports,
        scopes,
        libs,
        libRemap,
        resultPatch: true,
      }),
    });
  }

  jobs.sort(compareJobs);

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

  for (const file of selectedFiles(snapshots, prepared)) {
    const facts = copyFacts ? file.facts.map(copyFact) : file.facts;
    const { libs, libRemap } = selectJobLibraries(facts, file.cards);

    remapFactLibraries(
      facts,
      libs,
      libRemap,
    );

    jobs.push({
      seq: jobs.length,
      name: file.name,
      fileId: file.fileId,
      facts,
      imports: file.imports ?? new Map(),
      libs,
      scopes: file.scopes,
    });
  }

  // Группировка сохраняет локальность контекста, но не ставит барьеров между корнями.
  jobs.sort(compareJobs);

  return jobs;
}
