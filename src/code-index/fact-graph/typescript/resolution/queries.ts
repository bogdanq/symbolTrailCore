/** Отбор неразрешённых фактов и позиций одного пакетного запроса TypeScript. */
import type { Fact } from "../../model/types.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import type { LocalFactIndexes } from "../../resolution/fact-index.ts";
import type { ImportOrigin } from "../../imports/types.ts";
import {
  destructuredPositions,
  needsTscOrigin,
} from "../../resolution/holes.ts";
import { factPosition } from "../session/queries.ts";
import { stampThisPath } from "../receivers/this-paths.ts";
import { commonJsOriginAllowed } from "../commonjs/guard.ts";
import { exportedLocalPosition } from "../bindings/exports.ts";

export type OriginQuery = {
  fact: Fact;
  position: number;
  symbolPosition: number;
  needsOrigin: boolean;
  imported?: ImportOrigin;
  localRead?: true;
};

type QuerySelection = {
  session: TscSession;
  file: Node;
  facts: Fact[];
  indexes: LocalFactIndexes;
  importNames: ReadonlySet<string>;
  imports?: ReadonlyMap<string, ImportOrigin>;
};

function needsImportBinding(
  file: Node,
  fact: Fact,
  importNames: ReadonlySet<string>,
): boolean {
  return (
    (!fact.binding ||
      fact.binding.file !== file.id ||
      Boolean(fact.binding.repo)) &&
    fact.role !== "decl" &&
    fact.referenceKind !== "property-key" &&
    !fact.object &&
    importNames.has(fact.name)
  );
}

function selectOriginQuery(
  selection: QuerySelection,
  fact: Fact,
): OriginQuery | undefined {
  const { session, file, facts, indexes, importNames, imports } = selection;

  const exportedPosition = exportedLocalPosition(
    session,
    file,
    fact,
  );

  const binding = destructuredPositions.get(fact);

  if (binding != null) destructuredPositions.delete(fact);

  // symbolsAt уже объединяет запросы к одной позиции объявления.
  if (binding != null && fact.role === "ref" && exportedPosition == null) {
    return {
      fact,
      position: binding,
      symbolPosition: binding,
      needsOrigin: true,
      localRead: true,
    };
  }

  const needsOrigin = exportedPosition !== undefined || needsTscOrigin(fact);

  if (
    !needsOrigin &&
    !needsImportBinding(
      file,
      fact,
      importNames,
    )
  )
    return undefined;

  const position = factPosition(
    session,
    file.id,
    fact,
  );

  if (position == null) return undefined;

  if (
    !commonJsOriginAllowed(
      session,
      file.absPath,
      fact,
      position,
    )
  )
    return undefined;

  if (
    fact.object?.startsWith("this.") &&
    stampThisPath(
      session,
      file,
      indexes.of(facts),
      fact,
      position,
    )
  )
    return undefined;

  // Шаблон с тегом тоже имеет роль call, но заканчивается обратной кавычкой.
  if (
    binding != null &&
    fact.role === "call" &&
    fact.call_end != null &&
    session.sources.get(file.id)?.[fact.call_end - 1] === ")"
  )
    return { fact, position, symbolPosition: binding, needsOrigin };

  const imported =
    fact.role === "ref" && fact.referenceKind !== "property-key"
      ? imports?.get(`import:${position}`)
      : undefined;

  return {
    fact,
    position,
    symbolPosition:
      exportedPosition ?? imported?.reference?.factory.start ?? position,
    needsOrigin,
    imported,
  };
}

export function originQueries(
  session: TscSession,
  file: Node,
  facts: Fact[],
  indexes: LocalFactIndexes,
  imports?: ReadonlyMap<string, ImportOrigin>,
): OriginQuery[] {
  const queries: OriginQuery[] = [];

  const importNames = new Set(
    facts.filter((fact) => fact.importBinding).map((fact) => fact.name),
  );

  const selection = { session, file, facts, indexes, importNames, imports };

  for (const fact of facts) {
    const query = selectOriginQuery(selection, fact);

    if (query) queries.push(query);
  }

  return queries;
}
