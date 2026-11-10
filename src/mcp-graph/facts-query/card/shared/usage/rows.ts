import type { FactSite, QuerySource } from "../../../../types.ts";
import { libSourceText, siteGroupKey } from "../lines.ts";
import {
  positionOf,
  cardSnippet,
  formatLoc,
  parentLabel,
  printSiteList,
  roleWord,
  type HoistKey,
  type SitePrint,
} from "../index.ts";

export type UsageContext = {
  snippet: (site: FactSite) => string | undefined;
  signatures: boolean;
};

function siteTailText(
  site: FactSite,
  snippet: string | undefined,
  parent: string | undefined,
  range: string,
): string {
  const role = roleWord(site);
  const attr = site.jsxAttr ? ` @${site.jsxAttr}` : "";
  const likely = site.likely ? ` likely ${site.likely}` : "";
  const parentText = parent ? ` ${parent}` : "";
  const body = snippet ? `  ${snippet}` : "";
  const source = libSourceText(site);

  return `${role} ${site.name}${range ? ` ${range}` : ""}${attr}${parentText}${likely}${source ? `  ${source}` : ""}${body}`;
}

export function otherRolesLine(sites: FactSite[]): string | undefined {
  let read = 0;
  let key = 0;
  let write = 0;
  let type = 0;
  let imp = 0;
  let reexport = 0;
  let decl = 0;

  for (const s of sites) {
    if (s.role === "type") type += 1;

    else if (s.importKind === "reexport") reexport += 1;

    else if (s.role === "import") imp += 1;

    else if (s.role === "decl") decl += 1;

    else if (s.role === "ref") {
      if (s.referenceKind === "property-key") key += 1;

      else if (s.access === "write") write += 1;

      else read += 1;
    }
  }

  const parts: string[] = [];

  if (read) parts.push(`read ${read}`);

  if (key) parts.push(`key ${key}`);

  if (write) parts.push(`write ${write}`);

  if (type) parts.push(`type ${type}`);

  if (imp) parts.push(`import ${imp}`);

  if (reexport) parts.push(`reexport ${reexport}`);

  if (decl) parts.push(`decl ${decl}`);

  return parts.length ? parts.join(" · ") : undefined;
}

function placeOf(
  src: QuerySource,
  site: FactSite,
  context?: UsageContext,
): SitePrint {
  const label = parentLabel(
    src,
    site,
    context?.signatures,
  );

  const attr = site.jsxAttr ? `@${site.jsxAttr}` : "";
  const likely = site.likely ? `likely ${site.likely}` : "";
  const { line, column } = positionOf(src, site);

  const start = site.call_start ?? site.name_start;
  const end = site.call_end ?? site.name_end;

  const range =
    column == null && start != null && end != null ? `@${start}-${end}` : "";

  const mark = [attr, likely].filter(Boolean).join(" ");
  const parent = label && mark ? `${label}  ${mark}` : label;
  const snippet = context ? context.snippet(site) : cardSnippet(src, site);

  return {
    ...(site.repo ? { repo: site.repo } : {}),
    file: site.file,
    line: line ?? "?",
    occurrence: site.call_start ?? site.name_start,
    groupKey: siteGroupKey(site),
    parentKey: site.parent,
    ...(range ? { range } : {}),
    ...(column != null ? { column } : {}),
    role: roleWord(site),
    name: site.name,
    source: libSourceText(site),
    ...(parent ? { parent } : {}),
    ...(!label && mark ? { mark, form: mark } : {}),
    ...(snippet ? { snippet } : {}),
    single: siteTailText(
      site,
      snippet,
      label,
      range,
    ),
  };
}

function uniformRole(
  sites: readonly SitePrint[],
  known: WeakMap<readonly SitePrint[], boolean>,
): boolean {
  const hit = known.get(sites);

  if (hit != null) return hit;

  const role = sites[0]?.role;

  const same = sites.every((site) => site.role === role);

  known.set(sites, same);

  return same;
}

/** Секция call: роль и имя символа уже в шапке файла. */
function callLeaf(
  site: SitePrint,
  up: ReadonlySet<HoistKey>,
  symbol: string,
): string {
  const parts: string[] = [];

  if (site.name !== symbol) parts.push(site.name);

  if (site.range) parts.push(site.range);

  if (!up.has("parent") && site.parent) parts.push(site.parent);

  if (site.mark && !up.has("form")) parts.push(site.mark);

  if (site.source) parts.push(site.source);

  const head = parts.join(" ");

  return site.snippet
    ? head
      ? `${head}  ${site.snippet}`
      : site.snippet
    : head;
}

/** read / import / test: роль остаётся, пока в файле роли разные. Секция test роль call не повторяет. */
function otherLeaf(
  site: SitePrint,
  up: ReadonlySet<HoistKey>,
  symbol: string,
  uniform: boolean,
  dropCall: boolean,
): string {
  const parts: string[] = [];

  if (!uniform && !(dropCall && site.role === "call")) parts.push(site.role);

  if (site.name !== symbol) parts.push(site.name);

  if (site.range) parts.push(site.range);

  if (!up.has("parent") && site.parent) parts.push(site.parent);

  if (site.mark && !up.has("form")) parts.push(site.mark);

  if (site.source) parts.push(site.source);

  const head = parts.join(" ");

  return site.snippet
    ? head
      ? `${head}  ${site.snippet}`
      : site.snippet
    : head;
}

/** Один site файла: роль на строке, имя символа карточки снято. */
function otherOneLine(
  site: SitePrint,
  symbol: string,
  dropCall: boolean,
): string {
  const text = otherLeaf(
    site,
    new Set(),
    symbol,
    false,
    dropCall,
  ).trim();

  const loc = formatLoc(
    site.file,
    site.line ?? "?",
    site.column,
  );

  if (!text) return loc;

  const snippet = site.snippet?.trim();
  const gap = snippet && text === snippet ? "  " : " ";

  return `${loc}${gap}${text}`;
}

/** Секция call. Один site — `файл:строка:колонка call имя`, без заголовка файла. */
export function printCallPlaces(
  src: QuerySource,
  sites: FactSite[],
  symbol: string,
  fileCount: (file: string, shown: number) => number,
  context?: UsageContext,
): string[] {
  const rows = sites.map((site) =>
    placeOf(
      src,
      site,
      context,
    ),
  );

  return printSiteList(rows, {
    repoHeader: false,
    hoist: ["parent", "form"],
    pad: 0,
    mergeSnippet: true,
    collapseSame: true,
    fileLine: (file, group) => `${file}  ${fileCount(file, group.length)} call`,
    one: (site) => [
      `${formatLoc(
        site.file,
        site.line ?? "?",
        site.column,
      )} ${site.single ?? ""}`.trimEnd(),
    ],
    leaf: (site, up) =>
      callLeaf(
        site,
        up,
        symbol,
      ),
  });
}

/** Секции read/import и test. Один site — `файл:строка роль имя`. `dropCall` — шапка test уже сказала call. */
export function printOtherPlaces(
  src: QuerySource,
  sites: FactSite[],
  symbol: string,
  dropCall = false,
  context?: UsageContext,
): string[] {
  const rows = sites.map((site) =>
    placeOf(
      src,
      site,
      context,
    ),
  );

  const uniformOf = new WeakMap<readonly SitePrint[], boolean>();

  return printSiteList(rows, {
    repoHeader: false,
    hoist: ["parent", "form"],
    pad: 2,
    mergeSnippet: true,
    collapseSame: true,
    fileLine: (file) => file,
    one: (site) => [
      otherOneLine(
        site,
        symbol,
        dropCall,
      ),
    ],
    leaf: (site, up, fileSites) =>
      otherLeaf(
        site,
        up,
        symbol,
        uniformRole(fileSites, uniformOf),
        dropCall,
      ),
  });
}
