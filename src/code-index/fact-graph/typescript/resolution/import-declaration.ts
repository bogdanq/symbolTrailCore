import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { Fact, FactsMap } from "../../model/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import { stampHit } from "../../resolution/origin.ts";
import { aliasedSymbol } from "../symbols/aliases.ts";
import { hitFromSymbol } from "../declarations/resolve.ts";

export function stampImportDeclaration(
  session: TscSession,
  factsMap: FactsMap,
  file: Node,
  fact: Fact,
  raw: Symbol,
): boolean {
  if (
    fact.role !== "decl" ||
    !fact.importBinding ||
    !(raw.flags & SymbolFlags.Alias)
  )
    return false;

  const provider = aliasedSymbol(session, raw);

  if (provider.id === raw.id) return false;

  const hit = hitFromSymbol(
    session,
    factsMap,
    provider,
  );

  if (!hit) return false;

  if (hit.file === file.id && hit.symbol === fact.symbol && !hit.repo)
    return false;

  stampHit(
    fact,
    hit,
    file.id,
    "typescript",
  );

  return true;
}
