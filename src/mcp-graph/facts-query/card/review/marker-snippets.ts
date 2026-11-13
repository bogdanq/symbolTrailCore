/** Форматирование и объединение сниппетов мест использования. */
import type { FactSite, QuerySource } from "../../../types.ts";
import { packItems } from "../shared/lines.ts";
import { markSnippets } from "../../../source-delivery/output.ts";
import {
  positionOf,
  formatLine,
  joinByColumn,
  roleWord,
} from "../shared/index.ts";

export function siteTail(
  site: FactSite,
  withSnippet: boolean,
  dropRepo = false,
): string {
  const snip = withSnippet ? site.snippet?.trim() : "";
  const repo = !dropRepo && site.repo ? ` repo ${site.repo}` : "";

  const range =
    site.call_start != null && site.call_end != null
      ? ` @${site.call_start}-${site.call_end}`
      : "";

  return `${roleWord(site)} ${site.name}${range}${repo}${snip ? ` ${snip}` : ""}`;
}

function lineText(
  src: QuerySource,
  site: FactSite,
  indent: string,
  withSnippet: boolean,
  dropRepo = false,
): string {
  const { line, column } = positionOf(src, site);
  const head = line != null ? `${formatLine(line, column)} ` : "";

  return `${indent}${head}${siteTail(
    site,
    withSnippet,
    dropRepo,
  )}`;
}

export function mergeSameSnippet(
  src: QuerySource,
  sites: FactSite[],
): { site: FactSite; column?: number }[] {
  const out: {
    site: FactSite;
    column?: number;
    parts?: { name: string; column?: number }[];
  }[] = [];

  const at = new Map<
    string,
    {
      site: FactSite;
      column?: number;
      parts: { name: string; column?: number }[];
    }
  >();

  for (const site of sites) {
    const snippet = site.snippet?.trim() ?? "";

    if (!snippet || site.line == null) {
      out.push({ site, column: positionOf(src, site).column });
      continue;
    }

    const column = positionOf(src, site).column;

    const key = JSON.stringify([
      site.line,
      site.role,
      site.call_start,
      site.call_end,
      snippet,
    ]);

    const prev = at.get(key);

    if (!prev) {
      const row = { ...site, snippet };
      const item = { site: row, parts: [{ name: site.name, column }] };
      at.set(key, item);
      out.push(item);
      continue;
    }

    if (!prev.parts.some((part) => part.name === site.name)) {
      prev.parts.push({ name: site.name, column });
    }
  }

  for (const item of at.values()) {
    const joined = joinByColumn(item.parts, item.site.snippet ?? "");
    item.site.name = joined.name;
    item.column = joined.column;
  }

  return out;
}

function collapsedTail(
  site: FactSite,
  factName: string,
  uniform: boolean,
  dropRepo: boolean,
): string {
  const parts: string[] = [];

  if (!uniform) parts.push(roleWord(site));

  if (site.name !== factName) parts.push(site.name);

  if (!dropRepo && site.repo) parts.push(`repo ${site.repo}`);

  if (site.call_start != null && site.call_end != null)
    parts.push(`@${site.call_start}-${site.call_end}`);

  const snip = site.snippet?.trim() ?? "";
  const head = parts.join(" ");

  return snip ? (head ? `${head} ${snip}` : snip) : head;
}

type MarkerRow = { site: FactSite; column?: number };

type MarkerOptions = {
  name: string;
  uniform: boolean;
  collapse: boolean;
  withSnippet: boolean;
  dropRepo: boolean;
  indent: string;
};

/** Каждый адрес сохраняет собственный диапазон; общий хвост печатается один раз. */
export function printMarkerRows(
  src: QuerySource,
  rows: MarkerRow[],
  options: MarkerOptions,
): string[] {
  type Group = { original: string[]; locations: string[]; tail: string };

  const groups: Group[] = [];
  const at = new Map<string, Group>();

  for (const row of rows) {
    const site = row.site;
    const position = positionOf(src, site);

    const loc =
      position.line != null
        ? formatLine(position.line, row.column ?? position.column)
        : "";

    const originalTail = collapsedTail(
      site,
      options.name,
      options.uniform,
      options.dropRepo,
    );

    const gap = " ";

    const original = options.collapse
      ? `${options.indent}${loc}${loc && originalTail ? gap : ""}${originalTail}`.trimEnd()
      : lineText(
          src,
          site,
          options.indent,
          options.withSnippet,
          options.dropRepo,
        );

    const range =
      site.call_start != null && site.call_end != null
        ? `@${site.call_start}-${site.call_end}`
        : "";

    const location = `${loc}${range}`;

    if (site.snippet?.trim() || !location) {
      groups.push({
        original: [markSnippets(original, [{ ...site, line: position.line }])],
        locations: [],
        tail: "",
      });

      continue;
    }

    const withoutRange = {
      ...site,
      call_start: undefined,
      call_end: undefined,
    };

    const tail = options.collapse
      ? collapsedTail(
          withoutRange,
          options.name,
          false,
          options.dropRepo,
        )
      : siteTail(
          withoutRange,
          false,
          options.dropRepo,
        );

    const key = JSON.stringify([
      tail,
      site.parent,
      site.args,
      site.object,
      site.isNew,
      site.likely,
      site.jsxAttr,
      site.originResolution,
      site.binding,
    ]);

    let group = at.get(key);

    if (!group) {
      group = { original: [], locations: [], tail };
      at.set(key, group);
      groups.push(group);
    }

    group.original.push(original);
    group.locations.push(location);
  }

  return groups.flatMap((group) => {
    if (group.locations.length < 2) return group.original;

    const packed = packItems(
      group.locations,
      (locations) =>
        `${options.indent}${locations.join(" ")}${group.tail ? ` ${group.tail}` : ""}`,
    );

    return packed.join("\n").length < group.original.join("\n").length
      ? packed
      : group.original;
  });
}
