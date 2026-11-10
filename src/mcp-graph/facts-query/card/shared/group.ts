/** Список мест карточки. Заголовок группы — только если один ключ встретился ≥2 раз. */
import { formatLoc } from "./column.ts";
import { dedupeLines } from "./lines.ts";
import { groupsByRepo } from "./repo.ts";
import { groupByKey } from "./grouping.ts";
import { collapseLeaves, leafLine } from "./site-list/leaves.ts";
import { mergeSites } from "./site-list/merge.ts";
import type { HoistKey, SitePrint, SitePrintSpec } from "./site-list/types.ts";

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
): { header?: string; items: T[] }[] {
  return groupByKey(items, keyOf).map(({ key, items: grouped }) => ({
    ...(key && grouped.length >= 2 ? { header: key } : {}),
    items: grouped,
  }));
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

  const groups = hoistGroups(rows, (site) => keyValue(site, key));

  const rest = keys.slice(1);
  const out: string[] = [];

  for (const group of groups) {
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
      out.push(`  ${line}`);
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

function groupFiles(
  sites: SitePrint[],
): { file: string; items: SitePrint[] }[] {
  return groupByKey(sites, (site) => site.file).map(({ key, items }) => ({
    file: key,
    items,
  }));
}

function printFiles(sites: SitePrint[], spec: SitePrintSpec): string[] {
  const pad = " ".repeat(spec.pad);
  const out: string[] = [];

  for (const group of groupFiles(sites)) {
    if (group.items.length === 1 && spec.one) {
      const site = group.items[0]!;

      for (const line of spec.one(site)) out.push(`${pad}${line}`);

      continue;
    }

    out.push(`${pad}${spec.fileLine(group.file, group.items)}`);

    for (const line of printHoisted(
      group.items,
      spec.hoist,
      spec,
      group.items,
      new Set(),
    )) {
      out.push(`${pad}  ${line}`);
    }
  }

  return out;
}

/** Снимок один раз над файлами. `pad: 0` — тело снимка сдвигается на два пробела. */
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

    out.push(bucket.repo);

    for (const line of body) {
      out.push(spec.pad === 0 ? `  ${line}` : line);
    }
  }

  return out;
}

export function siteLoc(site: SitePrint): string {
  return formatLoc(
    site.file,
    site.line ?? "?",
    site.column,
    site.endLine,
  );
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
