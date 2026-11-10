/** Проверенные тела выбранного объявления и новых определений с адресами привязок. */
import type { DeclRow, FactPoint, QuerySource } from "../../../types.ts";
import { callBindingSections } from "../shared/call-binding.ts";
import type { RepoSection } from "../shared/repo.ts";
import { sourceSections } from "../shared/source.ts";
import type { loadCalleesPage } from "./page.ts";

type CalleesPage = ReturnType<typeof loadCalleesPage>;

export function calleeSourceSections(
  src: QuerySource,
  selected: FactPoint,
  page: CalleesPage,
  declaration: DeclRow | undefined,
): RepoSection[] {
  const targets: DeclRow[] = [];

  for (const row of page.definitions.fresh) {
    if (
      row.file !== selected.file ||
      row.repo !== selected.repo ||
      row.fact.symbol !== selected.symbol
    )
      targets.push(row);
  }

  const selectedSources =
    page.start === 0 ? sourceSections(src, [declaration]) : [];

  const definitionSources = sourceSections(src, targets);
  const known: Pick<FactPoint, "file" | "symbol" | "repo">[] = [selected];

  for (const row of page.definitions.targets) {
    known.push({ file: row.file, symbol: row.fact.symbol, repo: row.repo });
  }

  for (const site of page.previous) {
    if (!site.binding) continue;

    known.push({
      ...site.binding,
      repo: site.binding.repo ?? site.repo ?? selected.repo,
    });
  }

  // Покрытие исходников должно подавить адреса привязок до их форматирования.
  const bindings = callBindingSections(
    src,
    page.sites,
    { known, repo: selected.repo },
  );

  return [...bindings, ...selectedSources, ...definitionSources];
}
