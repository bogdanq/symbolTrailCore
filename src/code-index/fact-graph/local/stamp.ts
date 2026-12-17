/** Локальный origin: импорт, лексический binding, тип и член текущего класса. */
import type { Fact, FactsMap } from "../model/types.ts";
import { LocalFactIndexes } from "../resolution/fact-index.ts";
import type { Node } from "../../file-graph/types.ts";
import type { ImportOrigin } from "../imports/types.ts";
import { importOriginOf } from "../imports/loader-results.ts";
import { stampThisMember, stampThisClassLikely } from "./class-members.ts";
import { stampSameFileType } from "./declarations.ts";
import { hasSelfNameScope, stampBareName } from "./bindings.ts";
import { stampImported, type ImportResolutionContext } from "./imports.ts";

export type { ImportOrigin } from "../imports/types.ts";
export { localOriginsFromBindings } from "../imports/bindings.ts";

type LocalFactIndex = ReturnType<LocalFactIndexes["of"]>;

type LocalOriginContext = ImportResolutionContext & {
  fileId: string;
  index: LocalFactIndex;
};

function importCollisions(index: LocalFactIndex): Map<string, boolean> {
  const collisions = new Map<string, boolean>();

  for (const [name, declarations] of index.byName) {
    if (!declarations.some((fact) => fact.importBinding)) continue;

    collisions.set(
      name,
      declarations.some(
        (fact) => !fact.importBinding && !fact.object && !index.isMember(fact),
      ) ||
        index.bindings.get(name)?.some((binding) => !binding.symbol) === true,
    );
  }

  return collisions;
}

function stampFactoryImport(fact: Fact, context: LocalOriginContext): boolean {
  const binding = importOriginOf(fact, context.imported);

  if (!binding?.reference?.factory) return false;

  const candidate = { ...fact };

  stampImported(candidate, context);

  binding.pending = {
    origin: candidate.origin,
    originResolution: candidate.originResolution,
    likely: candidate.likely,
  };

  return true;
}

function stampLocalFact(
  fact: Fact,
  context: LocalOriginContext,
  collisions: ReadonlyMap<string, boolean>,
): void {
  if (fact.referenceKind === "property-key") return;

  const { fileId, index, imported } = context;

  if (index.selfNames.has(fact.name) && hasSelfNameScope(index, fact)) return;

  // Точную импортную цель сохраняем; binding и затенения уточняет TS по позиции.
  if (!fact.object && collisions.has(fact.name)) {
    if (!collisions.get(fact.name)) stampImported(fact, context);

    return;
  }

  if (stampFactoryImport(fact, context)) return;

  // При коллизии с импортом TSC выбирает binding по позиции и области видимости.
  if (
    !fact.object &&
    imported.has(fact.name) &&
    index.byName
      .get(fact.name)
      ?.some(
        (declaration) => !declaration.object && !index.isMember(declaration),
      )
  )
    return;

  if (stampImported(fact, context)) return;

  if (
    stampSameFileType(
      fileId,
      index,
      fact,
    )
  )
    return;

  if (
    stampThisMember(
      fileId,
      index,
      fact,
    )
  )
    return;

  if (
    stampBareName(
      fileId,
      index,
      fact,
    )
  )
    return;

  stampThisClassLikely(fact, index.classes);
}

export function stampOrigin(
  fileId: string,
  facts: Fact[],
  imported: Map<string, ImportOrigin>,
  factsMap: FactsMap,
  catalog?: Record<string, FactsMap>,
  currentRepo?: string,
  fileMap?: Record<string, Node>,
  indexes = new LocalFactIndexes(),
  fileMaps?: ReadonlyMap<string, Record<string, Node>>,
) {
  stampLocalOrigins(facts, {
    fileId,
    index: indexes.of(facts),
    imported,
    factsMap,
    catalog,
    currentRepo,
    fileMap,
    indexes,
    fileMaps,
  });
}

export function stampLocalOrigins(facts: Fact[], context: LocalOriginContext) {
  // Области ambient-деклараций и их контрактные цели подтверждает TypeScript.
  if (/\.d\.[cm]?ts$/.test(context.fileId)) return;

  const collisions = importCollisions(context.index);

  for (const fact of facts) {
    if (fact.role !== "call" && fact.role !== "ref" && fact.role !== "type")
      continue;

    stampLocalFact(
      fact,
      context,
      collisions,
    );
  }
}
