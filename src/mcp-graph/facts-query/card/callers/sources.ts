/** Исходники потребителей и новые адреса привязок одной страницы. */
import type {
  DeclRow,
  FactPoint,
  FactSite,
  QuerySource,
} from "../../../types.ts";
import { callBindingSections } from "../shared/call-binding.ts";
import type { RepoSection } from "../shared/repo.ts";
import { parentDeclaration, sourceSections } from "../shared/source.ts";

export function callerSourceSections(
  src: QuerySource,
  selected: FactPoint,
  sites: readonly FactSite[],
): RepoSection[] {
  const parents: DeclRow[] = [];
  const known: Pick<FactPoint, "file" | "symbol" | "repo">[] = [selected];
  const seen = new Set<string>();

  for (const site of sites) {
    if (!site.parent) continue;

    const target = {
      file: site.file,
      symbol: site.parent,
      repo: site.repo,
    };

    const key = JSON.stringify([target.repo, target.file, target.symbol]);

    if (seen.has(key)) continue;

    seen.add(key);
    known.push(target);

    const parent = parentDeclaration(src, site);

    if (parent) parents.push(parent);
  }

  // Покрытие исходников должно подавить адреса привязок до их форматирования.
  const sources = sourceSections(src, parents);

  const bindings = callBindingSections(
    src,
    sites,
    { known, repo: selected.repo },
  );

  return [...bindings, ...sources];
}
