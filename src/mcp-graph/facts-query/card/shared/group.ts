/** Список мест карточки. Заголовок группы — только если один ключ встретился ≥2 раз. */
import { formatLoc } from "./column.ts";
import { dedupeLines } from "./lines.ts";
import { groupsByRepo } from "./repo.ts";
import { groupByKey, printFileGroups } from "./grouping.ts";
import { collapseLeaves, leafLine } from "./site-list/leaves.ts";
import { mergeSites } from "./site-list/merge.ts";
import type { HoistKey, SitePrint, SitePrintSpec } from "./site-list/types.ts";
import { markSnippets } from "../../../source-delivery/output.ts";

export { joinByColumn, mergeSites } from "./site-list/merge.ts";
export type { HoistKey, SitePrint, SitePrintSpec } from "./site-list/types.ts";

function keyValue(site: SitePrint, key: HoistKey): string {
  if (key === "parent") return site.parent ?? "";

  if (key === "role") return site.role;

  return site.form ?? "";
}

/** Одинаковый непустой ключ ≥2 раз — заголовок. Пустой ключ и одиночки заголовка не получают. */
function hoistGroups<T>(
  items: T[],
  keyOf: (item: T) => string,
  identityOf: (item: T) => string,
): { header?: string; items: T[] }[] {
  return groupByKey(items, identityOf).map(({ items: grouped }) => {
    const header = grouped.length >= 2 ? keyOf(grouped[0]!) : undefined;

    return { header, items: grouped };
  });
}

function printGrouped(
  rows: SitePrint[],
  keys: HoistKey[],
  spec: SitePrintSpec,
  fileSites: SitePrint[],
  up: Set<HoistKey>,
): string[] {
  const key = keys[0];

  if (!key) {
    if (spec.collapseSame)
      return collapseLeaves(
        rows,
        spec,
        up,
        fileSites,
      );

    return dedupeLines(
      rows.map((site) =>
        leafLine(
          site,
          spec,
          up,
          fileSites,
        ),
      ),
    );
  }

  const label = (site: SitePrint) => keyValue(site, key);

  const groups = hoistGroups(
    rows,
    label,
    (site) =>
      key === "parent" && site.parent && site.parentKey
        ? JSON.stringify([site.parentKey, site.parent])
        : label(site),
  );

  const rest = keys.slice(1);
  const out: string[] = [];

  for (const group of groups) {
    if (out.length) out.push("");

    if (!group.header) {
      for (const line of printGrouped(
        group.items,
        rest,
        spec,
        fileSites,
        up,
      ))
        out.push(line);

      continue;
    }

    const next = new Set(up);
    next.add(key);
    out.push(group.header);

    for (const line of printGrouped(
      group.items,
      rest,
      spec,
      fileSites,
      next,
    )) {
      out.push(line ? ` ${line}` : "");
    }
  }

  return out;
}

function printHoisted(
  sites: SitePrint[],
  keys: HoistKey[],
  spec: SitePrintSpec,
  fileSites: SitePrint[],
  up: Set<HoistKey>,
): string[] {
  const rows = spec.mergeSnippet ? mergeSites(sites) : sites;

  return printGrouped(
    rows,
    keys,
    spec,
    fileSites,
    up,
  );
}

function printFiles(sites: SitePrint[], spec: SitePrintSpec): string[] {
  return printFileGroups(sites, {
    pad: spec.pad,
    fileLine: spec.fileLine,
    one: spec.one
      ? (site) =>
          spec.one?.(site).map((line) => markSnippets(line, [site])) ?? []
      : undefined,
    lines: (items) =>
      printHoisted(
        items,
        spec.hoist,
        spec,
        items,
        new Set(),
      ),
  });
}

/** Снимок один раз над файлами. `pad: 0` — один уровень внутри снимка. */
export function printSiteList(
  sites: SitePrint[],
  spec: SitePrintSpec,
): string[] {
  const out: string[] = [];

  for (const bucket of groupsByRepo(sites)) {
    const body = printFiles(bucket.items, spec);

    if (!bucket.repo || spec.repoHeader === false) {
      for (const line of body) out.push(line);

      continue;
    }

    if (out.length) out.push("");

    out.push(`repo ${bucket.repo}`);

    for (const line of body) {
      out.push(spec.pad === 0 && line ? ` ${line}` : line);
    }
  }

  return out;
}

export function siteLoc(site: SitePrint): string {
  const location = formatLoc(
    site.file,
    site.line ?? "?",
    site.column,
    site.endLine,
  );

  return site.offset == null ? location : `${location}@${site.offset}`;
}

/**
 * Родитель из symbol `file/inClass/inFunction/name/kind`.
 * Пустые слоты родителя не дают.
 */
export function parentFromSymbol(
  file: string,
  symbol: string | undefined,
  name: string,
): string | undefined {
  if (!symbol?.startsWith(`${file}/`)) return undefined;

  const parts = symbol.slice(file.length + 1).split("/");

  if (parts.length < 4 || parts[2] !== name) return undefined;

  const inClass = parts[0] ?? "";
  const inFunction = parts[1] ?? "";

  if (inFunction) return inFunction;

  if (inClass) return inClass;

  return undefined;
}
