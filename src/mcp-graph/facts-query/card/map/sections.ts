import type { MapSection } from "./more.ts";
import { groupsByRepo, type RepoSection } from "../shared/repo.ts";
import type { AreaRow } from "./model.ts";
import { mapDeclarationLines } from "./template.ts";

export function sectionLines(
  name: MapSection,
  rows: AreaRow[],
  page: { sites: AreaRow[]; start: number },
  repo?: string,
): RepoSection[] {
  if (rows.length === 0 || page.start >= rows.length) return [];

  const sites = page.sites;
  const totals = new Map<string | undefined, number>();

  for (const row of rows) {
    totals.set(row.repo, (totals.get(row.repo) ?? 0) + 1);
  }

  return groupsByRepo(sites.length ? sites : rows).map((bucket) => {
    const indent = bucket.repo && bucket.repo !== repo ? 2 : 0;

    return {
      repo: bucket.repo,
      lines: [
        `${name} ${sites.length ? bucket.items.length : 0} of ${totals.get(bucket.repo) ?? 0}`,
        ...(sites.length ? mapDeclarationLines(bucket.items, indent) : []),
        "",
      ],
    };
  });
}
