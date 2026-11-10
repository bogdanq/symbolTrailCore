/** Индекс владельцев точек и разрешение callable-родителя без форматирования. */
import type { Fact } from "../../../../../code-index/fact-graph";
import { searchHitKey, type SearchHit } from "../../../../types";
import { isCallableDecl } from "../../../shared";

export type ParentIndex = {
  named: Map<string, Fact[]>;
  symbols: Map<string, Fact | undefined>;
  owners: Map<string, string | undefined>;
};

function pickParentDecl(
  decls: readonly Fact[] | undefined,
  line: number,
): Fact | undefined {
  if (!decls?.length) return undefined;

  if (decls.length === 1) return decls[0]!;

  let best: Fact | undefined;
  let earliest = decls[0]!;

  for (const decl of decls) {
    if (decl.line < earliest.line) earliest = decl;

    if (decl.line > line) continue;

    if (!best || decl.line > best.line) best = decl;
  }

  return best ?? earliest;
}

export function createParentIndex(
  facts: readonly Fact[],
  address: Pick<SearchHit, "file" | "repo">,
): ParentIndex {
  const parents: ParentIndex = {
    named: new Map(),
    symbols: new Map(),
    owners: new Map(),
  };

  for (const fact of facts) {
    const point = searchHitKey({ ...fact, ...address });

    if (!parents.owners.has(point)) parents.owners.set(point, fact.parent);

    else if (parents.owners.get(point) !== fact.parent)
      parents.owners.set(point, undefined);

    if (fact.role !== "decl" || !isCallableDecl(fact)) continue;

    const declarations = parents.named.get(fact.name);

    if (declarations) declarations.push(fact);

    else parents.named.set(fact.name, [fact]);

    parents.symbols.set(
      fact.symbol,
      parents.symbols.has(fact.symbol) ? undefined : fact,
    );
  }

  return parents;
}

export function parentDeclaration(
  parents: ParentIndex,
  hit: SearchHit,
  parentName: string,
): Fact | undefined {
  const point = searchHitKey(hit);
  const owner = parents.owners.get(point);

  // Сохранённый parent точнее ближайшего одноимённого объявления выше строки.
  if (parents.owners.has(point)) {
    return owner ? parents.symbols.get(owner) : undefined;
  }

  return pickParentDecl(parents.named.get(parentName), hit.line);
}
