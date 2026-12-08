/** Листья списка: точные координаты и компактная печать повторяющегося текста. */
import { formatLine } from "../column.ts";
import { packItems } from "../lines.ts";
import type { HoistKey, SitePrint, SitePrintSpec } from "./types.ts";
import { markSnippets } from "../../../../source-delivery/output.ts";

type LeafGroup = {
  locs: string[];
  text: string;
  original: string[];
  sites: SitePrint[];
};

function leafLocation(site: SitePrint): string {
  if (site.line == null || site.line === "") return "";

  const line = formatLine(
    site.line,
    site.column,
    site.endLine,
  );

  return site.offset == null ? line : `${line}@${site.offset}`;
}

function collapsedLine(locs: readonly string[], text: string): string {
  if (locs.length === 0) return text;

  const head = locs.join(" ");

  if (!text) return head;

  const gap = " ";

  return `${head}${gap}${text}`;
}

function leafGroupKey(site: SitePrint, text: string, snippet: string): string {
  return JSON.stringify(
    snippet
      ? [site.parentKey ?? site.parent, snippet, text]
      : [
          site.groupKey ?? site.parent,
          site.role,
          site.name,
          site.form,
          site.mark,
          text,
        ],
  );
}

function packedLeafLines(group: LeafGroup): string[] {
  const original = () =>
    group.original.map((line, index) =>
      markSnippets(line, [group.sites[index]]),
    );

  if (group.original.length < 2 || group.locs.length !== group.original.length)
    return original();

  const packed = packItems(group.locs, (locs) =>
    collapsedLine(locs, group.text),
  );

  // Один уровень листа учитывается в сравнении длины готовых строк.
  const packedSize = packed.reduce(
    (size, line) => size + line.length + 1,
    Math.max(0, packed.length - 1),
  );

  const originalSize = group.original.reduce(
    (size, line) => size + line.length + 1,
    Math.max(0, group.original.length - 1),
  );

  if (packedSize >= originalSize) return original();

  const byLocation = new Map<string, SitePrint[]>();

  for (const [index, location] of group.locs.entries()) {
    const sites = byLocation.get(location) ?? [];
    sites.push(group.sites[index]);
    byLocation.set(location, sites);
  }

  return packed.map((line) => {
    const prefix = line.slice(0, line.length - group.text.length).trim();

    const sites = prefix
      .split(" ")
      .flatMap((location) => byLocation.get(location) ?? []);

    return markSnippets(line, sites);
  });
}

/** Общий текст печатается один раз, каждое вхождение сохраняет координату. */
export function collapseLeaves(
  rows: SitePrint[],
  spec: SitePrintSpec,
  up: ReadonlySet<HoistKey>,
  fileSites: SitePrint[],
): string[] {
  const groups: LeafGroup[] = [];
  const at = new Map<string, LeafGroup>();

  for (const site of rows) {
    const text = spec
      .leaf(site.range ? { ...site, range: undefined } : site, up, fileSites)
      .trim();

    const loc = leafLocation(site);
    const snippet = site.snippet?.trim() ?? "";

    const key = leafGroupKey(
      site,
      text,
      snippet,
    );

    let group = at.get(key);

    if (!group) {
      group = { locs: [], text, original: [], sites: [] };
      at.set(key, group);
      groups.push(group);
    }

    const originalText = site.range
      ? spec.leaf(site, up, fileSites).trim()
      : text;

    group.original.push(formatLeafLine(loc, originalText));

    group.sites.push(site);

    if (loc) group.locs.push(`${loc}${site.range ?? ""}`);
  }

  return groups.flatMap(packedLeafLines);
}

export function leafLine(
  site: SitePrint,
  spec: SitePrintSpec,
  up: ReadonlySet<HoistKey>,
  fileSites: SitePrint[],
): string {
  const text = spec.leaf(site, up, fileSites).trim();
  const loc = leafLocation(site);

  return markSnippets(formatLeafLine(loc, text), [site]);
}

function formatLeafLine(loc: string, text: string): string {
  if (!loc) return text;

  if (!text) return loc;

  const gap = " ";

  return `${loc}${gap}${text}`;
}
