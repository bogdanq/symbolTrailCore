/** Кандидаты React.lazy и перенос подтверждённой цели на вызов локального binding. */
import type { Fact } from "../model/types.ts";
import type { RawImport } from "../../file-graph/types.ts";
import type { ResolvedImport } from "../../file-graph/import-targets.ts";
import type { ImportOrigin } from "./types.ts";

export function addLoaderResults(
  map: Map<string, ImportOrigin>,
  declarations: ReadonlyMap<string, { source: string; importedName: string }>,
  imports: readonly RawImport[] | undefined,
  resolved: ReadonlyMap<string, ResolvedImport | null> | undefined,
): void {
  if (!resolved?.size) return;

  for (const raw of imports ?? []) {
    const reference = raw.loaderResult;

    if (!reference) continue;

    const target = resolved.get(raw.source);
    const factory = declarations.get(reference.factory.name);

    if (
      target &&
      factory?.source === "react" &&
      (reference.factory.member === "lazy"
        ? factory.importedName === "default" || factory.importedName === "*"
        : !reference.factory.member && factory.importedName === "lazy")
    ) {
      map.set(`import:${reference.start}`, {
        ...target,
        importedName: "default",
        reference,
      });
    }
  }
}

export function importOriginOf(
  fact: Fact,
  imported: ReadonlyMap<string, ImportOrigin>,
): ImportOrigin | undefined {
  return (
    (fact.role === "ref" && fact.name_start != null
      ? imported.get(`import:${fact.name_start}`)
      : undefined) ?? imported.get(fact.name)
  );
}

/** Единственный прямой default-результат дополняет origin вызова, сохраняя его binding. */
export function stampImportResults(
  facts: Fact[],
  imported: ReadonlyMap<string, ImportOrigin>,
  fileId: string,
): void {
  if (!facts.length || !imported.size) return;

  const directResults: { start: number; bindingEnd: number }[] = [];

  for (const origin of imported.values()) {
    const reference = origin.reference;

    if (reference?.bindingEnd != null) {
      directResults.push({
        start: reference.start,
        bindingEnd: reference.bindingEnd,
      });
    }
  }

  if (!directResults.length) return;

  const references = new Map<number, Fact>();
  const bindings = new Map<number, string>();

  for (const fact of facts) {
    if (
      fact.role === "ref" &&
      fact.referenceKind !== "property-key" &&
      fact.name_start != null
    )
      references.set(fact.name_start, fact);

    if (
      fact.role === "decl" &&
      fact.declKind === "variable" &&
      fact.span_end != null
    )
      bindings.set(fact.span_end, fact.symbol);
  }

  const targets = new Map<string, Fact>();

  for (const reference of directResults) {
    const fact = references.get(reference.start);
    const binding = bindings.get(reference.bindingEnd);

    if (binding && fact?.origin?.symbol) targets.set(binding, fact);
  }

  if (!targets.size) return;

  stampLoaderCalls(
    facts,
    targets,
    fileId,
  );
}

function stampLoaderCalls(
  facts: Fact[],
  targets: ReadonlyMap<string, Fact>,
  fileId: string,
): void {
  for (const fact of facts) {
    const origin = fact.origin;

    if (
      fact.role !== "call" ||
      fact.object ||
      origin?.file !== fileId ||
      !origin.symbol ||
      fact.originResolution?.target !== "binding"
    )
      continue;

    const target = targets.get(origin.symbol);

    if (!target?.origin) continue;

    fact.binding ??= { ...origin, symbol: origin.symbol };
    fact.origin = { ...target.origin };

    fact.originResolution = target.originResolution && {
      ...target.originResolution,
    };

    fact.likely = target.likely;
  }
}
