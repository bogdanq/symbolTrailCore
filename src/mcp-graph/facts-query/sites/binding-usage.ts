/** Обход цепочки привязок с пакетным чтением и сохранением порядка в глубину. */
import {
  factsByOrigin,
  factsByBinding,
  prefetchBindingFiles,
  prefetchRelations,
  prefetchExportDeclarations,
} from "../../store";
import type { FactSite, QuerySource } from "../../types";
import {
  bindingLookup,
  isBindingReference,
  targetKey,
  type BindingAlias,
  type BindingTarget,
} from "./binding-aliases";
import { usedBySites } from "./direct-usage";

export type BindingUsageReader = (root: BindingTarget) => FactSite[];

/** Общие фронты нескольких корней; выдача каждого сохраняет порядок в глубину. */
export function bindingUsageReader(
  src: QuerySource,
  roots: readonly BindingTarget[],
): BindingUsageReader {
  const lookup = bindingLookup(src);
  const unique = new Map(roots.map((root) => [targetKey(root), root]));
  const discovered = new Set(unique.keys());
  const children = new Map<string, BindingAlias[]>();
  let frontier: BindingTarget[] = [...unique.values()];

  while (frontier.length > 0) {
    prefetchRelations(src, frontier);

    prefetchBindingFiles(
      src,
      frontier.flatMap((target) =>
        [...factsByOrigin(src, target), ...factsByBinding(src, target)].filter(
          (row) => isBindingReference(row.fact),
        ),
      ),
    );

    const next: BindingTarget[] = [];

    for (const target of frontier) {
      const aliases = lookup(target);

      children.set(targetKey(target), aliases);

      for (const alias of aliases) {
        const key = targetKey(alias);

        if (discovered.has(key)) continue;

        discovered.add(key);
        next.push(alias);
      }
    }

    frontier = next;
  }

  prefetchExportDeclarations(src, [...children.values()].flat());

  return (root) => {
    const seen = new Set([targetKey(root)]);
    const pending = [...(children.get(targetKey(root)) ?? [])].reverse();
    const sites: FactSite[] = [];

    while (pending.length > 0) {
      const alias = pending.pop()!;
      const key = targetKey(alias);

      if (seen.has(key)) continue;

      seen.add(key);
      sites.push(...usedBySites(src, alias));

      const nested = children.get(key) ?? [];

      for (let i = nested.length - 1; i >= 0; i--) pending.push(nested[i]!);
    }

    return sites;
  };
}

export function bindingUsedBy(
  src: QuerySource,
  ofSymbol: string,
  ofRepo?: string,
): FactSite[] {
  const root = { symbol: ofSymbol, repo: ofRepo };

  return bindingUsageReader(src, [root])(root);
}
