/** Представление уже выбранных форм и мест; пагинация не зависит от группировки. */
import type { QuerySource } from "../../../types.ts";
import { groupsByRepo, type RepoSection } from "../shared/repo.ts";
import { formLabel } from "./form.ts";
import type { FormPage } from "./page.ts";
import { printFormSites, type ShapeContext } from "./rows.ts";

export function formSections(
  src: QuerySource,
  forms: FormPage[],
  context?: ShapeContext,
): RepoSection[] {
  const sections: RepoSection[] = [];

  for (const page of forms) {
    const totals = new Map<string | undefined, number>();

    for (const site of page.form.sites) {
      totals.set(site.repo, (totals.get(site.repo) ?? 0) + 1);
    }

    for (const bucket of groupsByRepo(
      page.sites.length ? page.sites : page.form.sites,
    )) {
      const pad = bucket.repo ? "" : " ";

      sections.push({
        repo: bucket.repo,
        lines: [
          `${pad}${formLabel(page.form.form)} ${totals.get(bucket.repo) ?? 0}`,
          ...printFormSites(
            src,
            page.sites.length ? bucket.items : [],
            context,
          ).map((line) => (line ? `${pad} ${line}` : "")),
        ],
      });
    }
  }

  return sections;
}
