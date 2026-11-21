/** Ключи уже показанных мест для исключения повторов среди похожих точек. */
import { factSiteKey, type FactsEnvelope } from "../../../types";

export const SIMILAR_CAP = 10;

export function sitePointKeys(sites: FactsEnvelope["sites"]): Set<string> {
  const keys = new Set<string>();

  for (const s of sites) {
    if (!("file" in s)) continue;

    keys.add(factSiteKey(s));
  }

  return keys;
}
