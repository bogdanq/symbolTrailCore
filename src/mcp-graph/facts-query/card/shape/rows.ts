/** Представление мест вызова внутри одной формы и снимка. */
import type { FactSite, QuerySource } from "../../../types.ts";
import { libSourceText, siteGroupKey } from "../shared/lines.ts";
import {
  positionOf,
  printSiteList,
  type HoistKey,
  type SitePrint,
} from "../shared/index.ts";
import { declarationEnd, parentDeclaration } from "../shared/source.ts";
import { parentLabel } from "../shared/snippet.ts";
import { formLabel, shapeForm } from "./form.ts";

export type ShapeContext = {
  snippet: (site: FactSite) => string | undefined;
};

export function printFormSites(
  src: QuerySource,
  sites: FactSite[],
  context?: ShapeContext,
): string[] {
  const rows: SitePrint[] = [];

  for (const bucket of shapeBuckets(sites)) {
    for (const site of bucket.sites)
      rows.push(
        shapePlace(
          src,
          site,
          bucket.sites.length,
          context,
        ),
      );
  }

  return printSiteList(rows, {
    repoHeader: false,
    hoist: ["parent"],
    pad: 0,
    mergeSnippet: true,
    collapseSame: true,
    fileLine: (file, group) =>
      `${file}  ${group[0]?.fileCount ?? group.length}`,
    one: (site) => {
      const loc =
        site.column != null ? `${site.line}:${site.column}` : `${site.line}`;

      const text = shapeLeaf(site, new Set());

      return [
        `${site.file}  ${site.fileCount ?? 1}`,
        text ? `  ${loc} ${text}` : `  ${loc}`,
      ];
    },
    leaf: (site, up) => shapeLeaf(site, new Set([...up, "form"])),
  });
}

function shapePlace(
  src: QuerySource,
  site: FactSite,
  total: number,
  context?: ShapeContext,
): SitePrint {
  const { line, column } = positionOf(src, site);
  const snippet = context?.snippet(site);
  const form = formLabel(shapeForm(site, snippet));
  const parent = context ? parentDeclaration(src, site) : undefined;

  const label =
    parent && declarationEnd(src, parent) != null
      ? parentLabel(src, site)
      : undefined;

  return {
    ...(site.repo ? { repo: site.repo } : {}),
    file: site.file,
    line: line ?? "?",
    occurrence: site.call_start,
    groupKey: JSON.stringify([siteGroupKey(site), shapeForm(site, snippet)]),
    parentKey: site.parent,
    ...(column != null ? { column } : {}),
    role: "call",
    name: site.name,
    form,
    source: libSourceText(site),
    ...(label ? { parent: label } : {}),
    ...(snippet ? { snippet } : {}),
    ...(column == null && site.call_start != null && site.call_end != null
      ? { range: `@${site.call_start}-${site.call_end}` }
      : {}),
    fileCount: total,
  };
}

function shapeLeaf(site: SitePrint, up: ReadonlySet<HoistKey>): string {
  const form = up.has("form") ? "" : `call ${site.form ?? site.name}`;
  const snippet = site.snippet ? `  ${site.snippet}` : "";
  const parent = !up.has("parent") && site.parent ? ` ${site.parent}` : "";
  const source = site.source ? `  ${site.source}` : "";

  return `${form}${parent}${site.range ? ` ${site.range}` : ""}${source}${snippet}`.trim();
}

function shapeBuckets(
  sites: FactSite[],
): { repo?: string; file: string; sites: FactSite[] }[] {
  const order: { repo?: string; file: string; sites: FactSite[] }[] = [];

  const at = new Map<
    string,
    { repo?: string; file: string; sites: FactSite[] }
  >();

  for (const site of sites) {
    const key = `${site.repo ?? ""}\0${site.file}`;
    let bucket = at.get(key);

    if (!bucket) {
      bucket = {
        ...(site.repo ? { repo: site.repo } : {}),
        file: site.file,
        sites: [],
      };

      at.set(key, bucket);
      order.push(bucket);
    }

    bucket.sites.push(site);
  }

  return order;
}
