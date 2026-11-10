/** Ключи уже показанных мест для исключения повторов среди похожих точек. */
import { factSiteKey, type FactSite } from "../../../types";

export const SIMILAR_CAP = 10;

export function sitePointKeys(sites: FactSite[]): Set<string> {
  const keys = new Set<string>();

  for (const s of sites) {
    if (typeof s.file !== "string" || typeof s.name !== "string") continue;

    keys.add(factSiteKey(s));
  }

  return keys;
}
