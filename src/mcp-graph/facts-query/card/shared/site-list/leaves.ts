/** Листья списка: точные координаты и компактная печать повторяющегося текста. */
import { formatLine } from "../column.ts";
import { packItems } from "../lines.ts";
import type { HoistKey, SitePrint, SitePrintSpec } from "./types.ts";

type LeafGroup = {
  locs: string[];
  text: string;
  snippet: string;
  original: string[];
};

function leafLocation(site: SitePrint): string {
  if (site.line == null || site.line === "") return "";

  return formatLine(
    site.line,
    site.column,
    site.endLine,
  );
}

function collapsedLine(
  locs: readonly string[],
  text: string,
  snippet: string,
): string {
  if (locs.length === 0) return text;

  const head = locs.join(" ");

  if (!text) return head;

  const gap = snippet && text === snippet ? "  " : " ";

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
  if (group.original.length < 2 || group.locs.length !== group.original.length)
    return group.original;

  const packed = packItems(group.locs, (locs) =>
    collapsedLine(
      locs,
      group.text,
      group.snippet,
    ),
  );

  // У листа всегда есть хотя бы два пробела от заголовка файла.
  const packedSize = packed.reduce(
    (size, line) => size + line.length + 2,
    Math.max(0, packed.length - 1),
  );

  const originalSize = group.original.reduce(
    (size, line) => size + line.length + 2,
    Math.max(0, group.original.length - 1),
  );

  return packedSize < originalSize ? packed : group.original;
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
      group = { locs: [], text, snippet, original: [] };
      at.set(key, group);
      groups.push(group);
    }

    const originalText = site.range
      ? spec.leaf(site, up, fileSites).trim()
      : text;

    group.original.push(
      formatLeafLine(
        loc,
        originalText,
        snippet,
      ),
    );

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

  return formatLeafLine(
    loc,
    text,
    site.snippet?.trim(),
  );
}

function formatLeafLine(loc: string, text: string, snippet?: string): string {
  if (!loc) return text;

  if (!text) return loc;

  const gap = snippet && text === snippet ? "  " : " ";

  return `${loc}${gap}${text}`;
}
