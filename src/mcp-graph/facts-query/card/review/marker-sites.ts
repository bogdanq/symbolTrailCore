/** Группировка мест использования по файлам и родительским объявлениям. */
import type { Fact } from "../../../../code-index/fact-graph";
import type { FactSite, QuerySource } from "../../../types.ts";
import { positionOf, formatLoc, roleWord } from "../shared/index.ts";
import { groupByKey } from "../shared/grouping.ts";
import { markFileSection } from "../../../source-delivery/output.ts";
import {
  siteTail,
  mergeSameSnippet,
  printMarkerRows,
} from "./marker-snippets.ts";

export type ReviewContext = {
  parent: (site: FactSite) => string | undefined;
  snippet: (site: FactSite) => string | undefined;
};

type LabelledSite = { site: FactSite; label?: string };

export function pushFiles(
  lines: string[],
  src: QuerySource,
  fact: Fact,
  sites: FactSite[],
  base: string,
  dropRepo: boolean,
  context: ReviewContext,
): void {
  const byFile = groupByKey(sites, (site) => site.file);

  for (const { key: file, items: fileSites } of byFile) {
    if (lines.length > 1) lines.push("");

    const body: string[] = [];

    if (fileSites.length === 1) {
      body.push(
        singleSiteLine(
          src,
          fileSites[0]!,
          base,
          dropRepo,
          context,
        ),
      );
    }

    else {
      body.push(`${base} ${file}`);

      const labelled = fileSites.map((site) => {
        const label = context.parent(site);

        return {
          key: JSON.stringify([site.parent, site.inFunction]),
          label,
          site,
        };
      });

      const parents = groupByKey(labelled, (entry) => entry.key);

      for (const { items } of parents) {
        if (body.length > 1) body.push("");

        pushParentGroup(
          body,
          src,
          fact.name,
          items,
          base,
          dropRepo,
          context,
        );
      }
    }

    for (const line of markFileSection(body)) lines.push(line);
  }
}

function singleSiteLine(
  src: QuerySource,
  site: FactSite,
  base: string,
  dropRepo: boolean,
  context: ReviewContext,
): string {
  const { line, column } = positionOf(src, site);

  const loc =
    line != null
      ? formatLoc(
          site.file,
          line,
          column,
        )
      : site.file;

  const label = context.parent(site);

  return `${base} ${loc} ${siteTail(
    site,
    false,
    dropRepo,
  )}${label ? ` ${label}` : ""}`;
}

function pushParentGroup(
  lines: string[],
  src: QuerySource,
  factName: string,
  group: readonly LabelledSite[],
  base: string,
  dropRepo: boolean,
  context: ReviewContext,
): void {
  const label = group[0]?.label;

  const parentSites = group.map((entry) => entry.site);

  const sorted = label
    ? [...parentSites].sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
    : parentSites;

  const contextual = sorted.map((site) => ({
    ...site,
    snippet: label ? context.snippet(site) : undefined,
  }));

  if (label) lines.push(`${base}  ${label}`);

  const indent = label ? `${base}   ` : `${base}  `;
  const collapse = Boolean(label && sorted.length >= 2);

  const rows: { site: FactSite; column?: number }[] = collapse
    ? mergeSameSnippet(src, contextual)
    : contextual.map((site) => ({ site }));

  const uniform = new Set(sorted.map((site) => roleWord(site))).size === 1;

  for (const line of printMarkerRows(
    src,
    rows,
    {
      name: factName,
      uniform,
      collapse,
      withSnippet: Boolean(label),
      dropRepo,
      indent,
    },
  ))
    lines.push(line);
}
