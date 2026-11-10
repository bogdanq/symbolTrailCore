import { factSiteKey, type FactSite } from "../../../types.ts";
import type { ReviewTarget } from "./target.ts";

export type ImpactGroup = ReviewTarget & { sites: FactSite[] };

/** Группировка сохраняет порядок целей и отсекает сайты до разрешения через индекс. */
export function impactCollector() {
  const groups = new Map<string, ImpactGroup>();
  const seen = new Set<string>();

  return {
    groups,
    take(site: FactSite): boolean {
      const key = JSON.stringify([factSiteKey(site), site.symbol]);

      if (seen.has(key)) return false;

      seen.add(key);

      return true;
    },
    add(target: ReviewTarget, site: FactSite): void {
      const { file, fact } = target;

      const groupKey = JSON.stringify([
        target.repo,
        file,
        fact.symbol ?? fact.name,
        fact.line,
      ]);

      let group = groups.get(groupKey);

      if (!group) {
        group = { ...target, sites: [] };
        groups.set(groupKey, group);
      }

      group.sites.push(site);
    },
  };
}
