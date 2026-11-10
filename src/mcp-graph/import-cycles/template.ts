/** Два формата cycles: файловые рёбра с координатами и связи снимков. */
import type { FactSite } from "../types.ts";
import {
  printSiteList,
  siteLoc,
  type HoistKey,
  type SitePrint,
} from "../facts-query/card/shared/index.ts";
import type { CardTemplate } from "../facts-query/card/shared/template.ts";

type CyclesFileInput = {
  total: number;
  sites: SitePrint[];
};

type CyclesRepoInput = {
  total: number;
  sites: readonly Pick<FactSite, "file" | "name">[];
};

export const cyclesFileTemplate: CardTemplate<CyclesFileInput> = {
  render: ({ total, sites }) => [`cycles ${total}`, printCycleEdges(sites)],
};

export const cyclesRepoTemplate: CardTemplate<CyclesRepoInput> = {
  render: ({ total, sites }) => [
    `cycles repo ${total}`,
    sites.map((site) => `  ${site.file} → ${site.name}`),
  ],
};

function cycleLeaf(site: SitePrint, up: ReadonlySet<HoistKey>): string {
  const parts: string[] = [];

  if (!up.has("form")) parts.push(site.form ?? `→ ${site.name}`);

  if (!up.has("parent") && site.parent) parts.push(site.parent);

  return parts.join(" ");
}

function printCycleEdges(sites: SitePrint[]): string[] {
  return printSiteList(sites, {
    hoist: ["parent", "form"],
    pad: 2,
    collapseSame: true,
    fileLine: (file) => file,
    one: (site) => {
      const loc = site.line == null ? site.file : siteLoc(site);

      return [`${loc} ${site.single ?? ""}`.trimEnd()];
    },
    leaf: (site, up) => cycleLeaf(site, up),
  });
}
