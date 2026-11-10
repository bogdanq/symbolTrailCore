/** Индекс деклараций файла сохраняет порядок фактов и все префиксы символов. */
import type { Fact } from "../../../../../code-index/fact-graph";

export type FileDeclarationReader = (
  symbol: string,
  child?: Fact,
) => Fact | undefined;

/** Из одноимённых родителей выбирается ближайший span левее ребёнка. */
function suffixedDeclaration(
  candidates: readonly Fact[],
  child: Fact | undefined,
): Fact | undefined {
  if (candidates.length === 1) return candidates[0];

  const span = child?.span_start;

  if (span == null) return undefined;

  let best: Fact | undefined;

  for (const fact of candidates) {
    const start = fact.span_start;

    if (start == null || start >= span) continue;

    if (!best || (best.span_start ?? -1) < start) best = fact;
  }

  return best;
}

export function indexFileDeclarations(
  facts: readonly Fact[],
): FileDeclarationReader {
  const exact = new Map<string, Fact>();
  const prefixes = new Map<string, Fact[]>();

  for (const fact of facts) {
    const symbol = fact.symbol;

    if (fact.role !== "decl" || !symbol) continue;

    if (!exact.has(symbol)) exact.set(symbol, fact);

    let slash = symbol.indexOf("/");

    while (slash >= 0) {
      const prefix = symbol.slice(0, slash);
      const candidates = prefixes.get(prefix);

      if (candidates) candidates.push(fact);

      else prefixes.set(prefix, [fact]);

      slash = symbol.indexOf("/", slash + 1);
    }
  }

  return (symbol, child) =>
    exact.get(symbol) ?? suffixedDeclaration(prefixes.get(symbol) ?? [], child);
}
