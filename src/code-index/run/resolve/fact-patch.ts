/** Исполнитель возвращает только изменения семантики; синтаксис остаётся в каталоге. */
import type { Fact } from "../../fact-graph/model/types.ts";
import { copyFact } from "../../fact-graph/builder/cache.ts";
import { factLibraryReferences } from "../../fact-graph/libraries/references.ts";
import { remapFactLibraries } from "./library-remap.ts";
import type {
  SemanticFactChange,
  SemanticFactField,
  SemanticFactState,
  SemanticFactsPatch,
  SemanticJob,
} from "./protocol.ts";

// stampOneSnapshot меняет только эти поля, включая вложенные origin и originResolution.
const SEMANTIC_FIELDS: readonly SemanticFactField[] = [
  "origin",
  "binding",
  "originResolution",
  "lib",
  "likely",
  "overrides",
  "targetCandidates",
];

const has = (value: object, field: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(value, field);

const EMPTY_STATE: SemanticFactState = Object.freeze({});

export function captureFactState(facts: readonly Fact[]): SemanticFactState[] {
  return facts.map((fact) => {
    let state: Record<string, unknown> | undefined;

    for (const field of SEMANTIC_FIELDS) {
      if (!has(fact, field)) continue;

      const value = fact[field];
      state ??= {};

      state[field] =
        value && typeof value === "object" ? structuredClone(value) : value;
    }

    return (state as SemanticFactState | undefined) ?? EMPTY_STATE;
  });
}

function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;

  if (!left || !right || typeof left !== "object" || typeof right !== "object")
    return false;

  const before = left as Record<string, unknown>;
  const after = right as Record<string, unknown>;
  const keys = Object.keys(before);

  return (
    keys.length === Object.keys(after).length &&
    keys.every((key) => has(after, key) && sameValue(before[key], after[key]))
  );
}

export function createFactsPatch(
  facts: readonly Fact[],
  before: readonly SemanticFactState[],
): SemanticFactsPatch {
  if (facts.length !== before.length)
    throw new Error("Semantic resolution changed the number of facts");

  const changes: SemanticFactChange[] = [];
  const libraries: number[] = [];

  for (let index = 0; index < facts.length; index += 1) {
    const fact = facts[index]!;
    const previous = before[index]!;
    let set: Record<string, unknown> | undefined;
    let unset: SemanticFactField[] | undefined;

    if (factLibraryReferences(fact).length) libraries.push(index);

    for (const field of SEMANTIC_FIELDS) {
      const present = has(fact, field);
      const existed = has(previous, field);

      if (present === existed && sameValue(fact[field], previous[field]))
        continue;

      if (present) {
        set ??= {};
        set[field] = fact[field];
      }

      else {
        unset ??= [];
        unset.push(field);
      }
    }

    if (set || unset)
      changes.push({
        index,
        ...(set ? { set: set as Partial<SemanticFactState> } : {}),
        ...(unset ? { unset } : {}),
      });
  }

  return { count: facts.length, changes, libraries };
}

/** Каталог принадлежит текущему запуску; меняются только перечисленные поля факта. */
export function applyFactsPatch(
  facts: Fact[],
  patch: SemanticFactsPatch,
): void {
  if (facts.length !== patch.count)
    throw new Error("Semantic fact patch does not match the input file");

  const seen = new Set<number>();

  for (const change of patch.changes) {
    if (
      !Number.isSafeInteger(change.index) ||
      change.index < 0 ||
      change.index >= facts.length ||
      seen.has(change.index)
    )
      throw new Error(`Invalid semantic fact patch index: ${change.index}`);

    seen.add(change.index);

    for (const field of [
      ...Object.keys(change.set ?? {}),
      ...(change.unset ?? []),
    ]) {
      if (!SEMANTIC_FIELDS.includes(field as SemanticFactField))
        throw new Error(`Invalid semantic fact patch field: ${field}`);
    }
  }

  for (const change of patch.changes) {
    const fact = facts[change.index]!;
    Object.assign(fact, change.set);

    for (const field of change.unset ?? []) delete fact[field];
  }
}

/** Получатель уже владеет своей копией массива после postMessage. */
export function remapJobLibraries(job: SemanticJob): void {
  remapFactLibraries(
    job.facts,
    job.libs,
    job.libRemap ?? [],
  );
}

/** Старый workerURL получает прежний payload и может вернуть полный массив фактов. */
export function legacySemanticJob(job: SemanticJob): SemanticJob {
  if (!job.resultPatch && !job.libRemap) return job;

  const { resultPatch: _patch, libRemap, ...rest } = job;
  const copy = { ...rest, facts: job.facts.map(copyFact), libRemap };
  remapJobLibraries(copy);
  delete copy.libRemap;

  return copy;
}
