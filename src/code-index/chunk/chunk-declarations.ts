/** Отбор объявлений чанков и чистых reexport-barrel. */
import type { Fact } from "../fact-graph/model/types.ts";
import type { Node } from "../file-graph/types.ts";

const CHUNK_DECL_KINDS = new Set(["function", "class", "method"]);

function isExportedTopLevelVariable(
  fact: Fact,
  fileId: string,
  file: Node,
): boolean {
  if (fact.declKind !== "variable") return false;

  if (fact.inFunction || fact.inClass) return false;

  const site = file.exports[fact.name];

  return site != null && site.file === fileId;
}

function isTopLevelType(fact: Fact): boolean {
  return fact.declKind === "type" && !fact.inFunction && !fact.inClass;
}

function isChunkDecl(fact: Fact, fileId: string, file: Node): boolean {
  if (fact.role !== "decl" || fact.span_start == null || fact.span_end == null)
    return false;

  if (fact.declKind != null && CHUNK_DECL_KINDS.has(fact.declKind)) return true;

  if (isTopLevelType(fact)) return true;

  return isExportedTopLevelVariable(
    fact,
    fileId,
    file,
  );
}

export function chunkDeclarations(
  fileId: string,
  file: Node,
  facts: Fact[],
): Fact[] {
  const declarations = facts
    .filter((fact) =>
      isChunkDecl(
        fact,
        fileId,
        file,
      ),
    )
    .sort((a, b) => {
      const difference = (a.span_start ?? 0) - (b.span_start ?? 0);

      return difference !== 0 ? difference : a.symbol.localeCompare(b.symbol);
    });

  const chosen = new Map<string, Fact>();

  for (const fact of declarations) chosen.set(fact.symbol, fact);

  return [...chosen.values()];
}

/**
 * Чистый barrel: только reexport, нет call/decl/type.
 */
export function isPureReexportBarrel(file: Node, facts: Fact[]): boolean {
  if (file.out.length === 0) return false;

  if (!file.out.every((e) => e.kind === "reexport")) return false;

  return !facts.some(
    (f) => f.role === "call" || f.role === "decl" || f.role === "type",
  );
}
