/** Все определения SCIP-символа сохраняются до выбора точного результата. */
import type { Fact, FactsMap } from "../model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import { declAtPosition, originTargetOf } from "../resolution/origin.ts";
import type { IndexedTarget } from "../resolution/target-candidates.ts";
import { sourceLinesOf, type TscSession } from "../semantic/session.ts";
import {
  SCIP_DEF,
  type ScipDocument,
  type ScipJson,
  type ScipOccurrence,
} from "./input.ts";

export type ScipTargets = { targets: IndexedTarget[]; complete: boolean };

/** Локальные SCIP ID принадлежат документу; глобальные ID общие для индекса. */
export function symbolKey(file: string, symbol: string): string {
  return symbol.startsWith("local ") ? JSON.stringify([file, symbol]) : symbol;
}

function declarationContext(
  file: string,
  factsMap: FactsMap,
  session: TscSession,
) {
  const candidates: Fact[] = [];
  const declarations = new Map<string | undefined, Fact>();

  for (const fact of factsMap[file]?.facts ?? []) {
    if (fact.role !== "decl") continue;

    declarations.set(fact.symbol, fact);

    if (fact.declKind !== "object") candidates.push(fact);
  }

  return {
    file,
    candidates,
    declarations,
    source: session.sources.get(file) ?? "",
    starts: sourceLinesOf(session, file).starts,
  };
}

function targetForOccurrence(
  occurrence: ScipOccurrence,
  context: ReturnType<typeof declarationContext>,
): IndexedTarget | undefined {
  const range = occurrence.range;
  const [row, column] = range ?? [];

  if (row == null || column == null || context.starts[row] == null)
    return undefined;

  const position = context.starts[row] + column;

  const name =
    range?.length === 3 && range[2] != null
      ? context.source.slice(position, context.starts[row] + range[2])
      : undefined;

  const declaration = declAtPosition(
    context.candidates,
    position,
    row + 1,
    name,
  );

  if (!declaration?.symbol || (name && declaration.name !== name))
    return undefined;

  const target = originTargetOf(
    declaration,
    context.declarations.get(declaration.parent ?? "")?.declKind === "type",
  );

  return target === "unresolved"
    ? undefined
    : {
        kind: "indexed",
        file: context.file,
        symbol: declaration.symbol,
        target,
      };
}

function addDocumentTargets(
  definitions: Map<string, ScipTargets>,
  document: ScipDocument,
  context: ReturnType<typeof declarationContext>,
): void {
  for (const occurrence of document.occurrences ?? []) {
    const roles = occurrence.symbol_roles ?? occurrence.symbolRoles ?? 0;

    if (!occurrence.symbol || !(roles & SCIP_DEF)) continue;

    const key = symbolKey(context.file, occurrence.symbol);
    const result = definitions.get(key) ?? { targets: [], complete: true };
    const target = targetForOccurrence(occurrence, context);
    definitions.set(key, result);

    if (target) result.targets.push(target);

    else result.complete = false;
  }
}

export function collectScipTargets(
  json: ScipJson,
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  session: TscSession,
): Map<string, ScipTargets> {
  const definitions = new Map<string, ScipTargets>();

  for (const document of json.documents ?? []) {
    const file = document.relative_path ?? document.relativePath;

    if (!file || !fileMap[file]) continue;

    addDocumentTargets(
      definitions,
      document,
      declarationContext(
        file,
        factsMap,
        session,
      ),
    );
  }

  return definitions;
}
