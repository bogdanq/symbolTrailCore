/** Представление найденных мест с группировкой по родительскому объявлению. */
import type { QuerySource, SearchHit } from "../../../../types.ts";
import {
  parentFromSymbol,
  printSiteList,
  siteLoc,
  type HoistKey,
  type SitePrint,
} from "../../shared/index.ts";
import { parentAddressReader } from "./parents.ts";
import { pointSite } from "./site.ts";

function findPlace(
  src: QuerySource,
  readParent: ReturnType<typeof parentAddressReader>,
  hit: SearchHit,
): SitePrint {
  const site = pointSite(src, hit);

  const parentName = parentFromSymbol(
    hit.file,
    hit.symbol,
    hit.name,
  );

  const parentAt = parentName ? readParent(hit, parentName) : undefined;
  const parent = parentName === "anonymous" && parentAt ? parentAt : parentName;

  return {
    ...site,
    groupKey: parentAt ?? parentName,
    parentKey: parentAt ?? parentName,
    ...(parent ? { parent } : {}),
    ...(parentAt ? { parentAt } : {}),
  };
}

function shownParent(site: SitePrint, up: ReadonlySet<HoistKey>): string {
  if (up.has("parent")) return "";

  return site.parentAt ?? site.parent ?? "";
}

function findLeaf(site: SitePrint, up: ReadonlySet<HoistKey>): string {
  const parent = shownParent(site, up);

  const label = up.has("role")
    ? parent
    : [site.role, site.name, parent].filter(Boolean).join(" ");

  return [label, site.range, site.source].filter(Boolean).join(" ");
}

export function printFindHits(
  src: QuerySource,
  hits: SearchHit[],
  pad: 0 | 2,
): string[] {
  const parents = parentAddressReader(src);

  return printSiteList(
    hits.map((hit) =>
      findPlace(
        src,
        parents,
        hit,
      ),
    ),
    {
      hoist: ["role", "parent"],
      repoHeader: false,
      pad,
      collapseSame: true,
      fileLine: (file) => file,
      one: (site) => {
        const parent = site.parentAt ?? site.parent ?? "";
        const tail = [site.single, parent].filter(Boolean).join(" ");

        return [`${siteLoc(site)} ${tail}`.trimEnd()];
      },
      leaf: (site, up) => findLeaf(site, up),
    },
  );
}
