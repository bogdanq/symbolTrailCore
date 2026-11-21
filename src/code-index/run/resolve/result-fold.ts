/** Ответ сразу заменяет файл каталога; порядок библиотечных индексов закрепляется в конце. */
import type { Fact, FactsMap, LibCard } from "../../fact-graph/model/types.ts";
import {
  bindLibCards,
  libCards,
  rebindLibReference,
  takeLib,
} from "../../fact-graph/libraries/cards.ts";
import {
  factLibraryReferences,
  matchingLibCards,
} from "../../fact-graph/libraries/references.ts";
import type { SemanticResult } from "./protocol.ts";
import type { SemanticTask } from "./task.ts";
import { applyFactsPatch } from "./fact-patch.ts";

class ResultFold {
  private readonly initial = new Map<string, LibCard[]>();

  private readonly unmapped = new WeakMap<
    NonNullable<Fact["lib"]>,
    LibCard[]
  >();

  private readonly completed = new Set<number>();
  private readonly libraryFacts = new Map<number, NonNullable<Fact["lib"]>[]>();

  constructor(
    private readonly catalog: Record<string, FactsMap>,
    private readonly jobs: readonly SemanticTask[],
  ) {
    for (const job of jobs) {
      if (!this.initial.has(job.name))
        this.initial.set(job.name, libCards(catalog[job.name]));
    }
  }

  accept(job: SemanticTask, result: SemanticResult): void {
    if (job.seq !== result.seq || this.completed.has(result.seq))
      throw new Error(`Unexpected semantic result sequence: ${result.seq}`);

    const files = this.catalog[job.name];

    if (!files?.[job.fileId])
      throw new Error(
        `Unknown semantic result file: ${job.name}/${job.fileId}`,
      );

    const facts = result.patch ? files[job.fileId]!.facts : result.facts;

    if (result.patch) applyFactsPatch(facts, result.patch);

    const references: NonNullable<Fact["lib"]>[] = [];

    const candidates = result.patch
      ? result.patch.libraries.map((index) => {
          const fact = facts[index];

          if (!fact || !factLibraryReferences(fact).length)
            throw new Error(`Invalid semantic library fact index: ${index}`);

          return fact;
        })
      : facts;

    for (const fact of candidates) {
      for (const lib of factLibraryReferences(fact)) {
        references.push(lib);

        if (
          !rebindLibReference(
            files,
            result.libs,
            lib,
          )
        )
          this.unmapped.set(lib, matchingLibCards(result.libs, lib));
      }
    }

    files[job.fileId] = { facts };
    this.libraryFacts.set(job.seq, references);
    this.completed.add(result.seq);
  }

  finish(): void {
    if (this.completed.size !== this.jobs.length)
      throw new Error("Semantic result catalog is incomplete");

    const arrivals = new Map<string, LibCard[]>();

    for (const [name, cards] of this.initial) {
      const files = this.catalog[name]!;
      arrivals.set(name, libCards(files));
      bindLibCards(files, cards);
    }

    for (const job of [...this.jobs].sort(
      (left, right) => left.seq - right.seq,
    )) {
      const files = this.catalog[job.name]!;

      for (const lib of this.libraryFacts.get(job.seq) ?? []) {
        const unresolved = this.unmapped.get(lib);

        if (unresolved) {
          for (const card of unresolved) takeLib(files, card);

          continue;
        }

        rebindLibReference(
          files,
          arrivals.get(job.name)!,
          lib,
        );
      }
    }
  }
}

export function createResultFold(
  catalog: Record<string, FactsMap>,
  jobs: readonly SemanticTask[],
) {
  const fold = new ResultFold(catalog, jobs);

  return { accept: fold.accept.bind(fold), finish: fold.finish.bind(fold) };
}
