/** Покрытие категорий относится к префиксу курсора, а не к числу печатных строк. */
import type { FactSite } from "../../../types";
import { roleWord } from "../shared/lines";

export function categoryCoverage(
  sites: readonly FactSite[],
  tests: ReadonlySet<FactSite>,
  next: number,
): string {
  const counts = new Map<string, { total: number; covered: number }>();

  for (const [index, site] of sites.entries()) {
    const key = `${tests.has(site) ? "test" : "prod"} ${roleWord(site)}`;
    const count = counts.get(key) ?? { total: 0, covered: 0 };
    count.total++;

    if (index < next) count.covered++;

    counts.set(key, count);
  }

  return (
    "categories covered · " +
    [...counts]
      .map(([key, count]) => `${key} ${count.covered}/${count.total}`)
      .join(" · ")
  );
}
