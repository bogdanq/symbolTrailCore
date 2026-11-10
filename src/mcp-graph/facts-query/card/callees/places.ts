/** Группировка выбранных мест не меняет их адресную идентичность. */
import type { FactSite, QuerySource } from "../../../types.ts";
import { libSourceText, siteGroupKey } from "../shared/lines.ts";
import { mergeSites } from "../shared/group.ts";
import {
  calleeText,
  positionOf,
  cardSnippet,
  printSiteList,
  siteLoc,
  type HoistKey,
  type SitePrint,
} from "../shared/index.ts";

type CallContext = "none" | "args" | "snippet";

function callText(
  site: Pick<SitePrint, "name" | "mark" | "snippet" | "source">,
): string {
  const context = site.snippet ?? site.mark;

  return `call ${site.name}${site.source ? `  ${site.source}` : ""}${context ? `  ${context}` : ""}`;
}

function calleePlace(
  src: QuerySource,
  site: FactSite,
  context: CallContext,
): SitePrint {
  const { line, column } = positionOf(src, site);
  const snippet = context === "snippet" ? cardSnippet(src, site) : undefined;
  const form = calleeText(site, false);

  const args =
    context !== "none" && site.args?.length ? `(${site.args.join(", ")})` : "";

  const range =
    column == null && site.call_start != null && site.call_end != null
      ? `@${site.call_start}-${site.call_end}`
      : "";

  return {
    ...(site.repo ? { repo: site.repo } : {}),
    file: site.file,
    line: line ?? "?",
    occurrence: site.call_start,
    groupKey: siteGroupKey(site),
    parentKey: site.parent,
    ...(range ? { range } : {}),
    ...(column != null ? { column } : {}),
    role: "call",
    name: form,
    form,
    source: libSourceText(site),
    ...(snippet ? { snippet } : {}),
    ...(args ? { mark: args } : {}),
  };
}

export function printCallees(
  src: QuerySource,
  sites: FactSite[],
  inRepo: boolean,
  context: CallContext,
): string[] {
  const shown = new Map<string, string>();

  const rows = mergeSites(
    sites.map((site) =>
      calleePlace(
        src,
        site,
        context,
      ),
    ),
  );

  return printSiteList(
    rows.map((row) => {
      if (!row.snippet) return row;

      const key = JSON.stringify([row.repo, row.file, row.line, row.snippet]);

      const group = JSON.stringify([
        row.parentKey,
        row.form,
        row.name,
        row.mark,
      ]);

      const owner = shown.get(key);

      const snippet =
        owner === undefined || owner === group ? row.snippet : undefined;

      if (owner === undefined) shown.set(key, group);

      return {
        ...row,
        snippet,
      };
    }),
    {
      hoist: ["form"],
      repoHeader: false,
      pad: inRepo ? 0 : 2,
      collapseSame: true,
      fileLine: (file) => file,
      one: (site) => [`${siteLoc(site)} ${callText(site)}`],
      leaf: (site, up: ReadonlySet<HoistKey>) => {
        if (up.has("form"))
          return [site.mark, site.source, site.snippet]
            .filter(Boolean)
            .join("  ");

        return callText(site);
      },
    },
  );
}
