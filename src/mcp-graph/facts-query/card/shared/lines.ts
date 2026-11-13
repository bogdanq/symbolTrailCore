import type { FactSite } from "../../../types.ts";
import { groupsByRepo } from "./repo.ts";

/** Подпись индекса в одну строку: переносы читаются как места карточки. */
export function oneLine(text: string): string {
  return text.replace(/\r?\n[ \t]*/g, " ").trim();
}

/** Одинаковые отрендеренные строки — один раз (движок держит сайты с тем же ключом при разном origin). */
export function dedupeLines(lines: string[]): string[] {
  const seen = new Set<string>();

  return lines.filter((l) => {
    if (seen.has(l)) return false;

    seen.add(l);

    return true;
  });
}

/** Строка списка карточки. `text` — хвост после локации, без ведущего пробела. `repo` — шапка снимка, не хвост. */
export type CardSiteRow = {
  file: string;
  line?: number | string;
  column?: number;
  text: string;
  repo?: string;
};

function locOf(line: number | string, column?: number): string {
  return column != null ? `${line}:${column}` : `${line}`;
}

/**
 * Один файл в списке несколько раз — id один раз, строки ниже без id.
 * Один site остаётся `  файл:строка хвост`.
 */
function fileLines(rows: CardSiteRow[]): string[] {
  const groups: {
    file: string;
    rows: CardSiteRow[];
    seen: Set<string>;
  }[] = [];

  const at = new Map<string, (typeof groups)[number]>();

  for (const row of rows) {
    let g = at.get(row.file);

    if (!g) {
      g = { file: row.file, rows: [], seen: new Set() };
      at.set(row.file, g);
      groups.push(g);
    }

    const sig = `${row.line ?? ""}\0${row.column ?? ""}\0${row.text}`;

    if (g.seen.has(sig)) continue;

    g.seen.add(sig);
    g.rows.push(row);
  }

  const out: string[] = [];

  for (const g of groups) {
    if (g.rows.length === 1) {
      const r = g.rows[0]!;

      const loc =
        r.line != null && r.line !== ""
          ? `${g.file}:${locOf(r.line, r.column)}`
          : g.file;

      out.push(` ${loc} ${r.text}`);
      continue;
    }

    out.push(` ${g.file}`);

    for (const r of g.rows) {
      out.push(
        r.line != null && r.line !== ""
          ? `  ${locOf(r.line, r.column)} ${r.text}`
          : `  ${r.text}`,
      );
    }
  }

  return out;
}

/** Файлы одного снимка вместе. Имя снимка один раз над ними. */
export function cardSiteLines(rows: CardSiteRow[]): string[] {
  const out: string[] = [];

  for (const bucket of groupsByRepo(rows)) {
    if (bucket.repo) out.push(`repo ${bucket.repo}`);

    out.push(...fileLines(bucket.items));
  }

  return out;
}

/** Роль словом: call, key, read, write, type, import. ref без access — read. */
export function roleWord(site: FactSite): string {
  if (site.role === "call") return "call";

  if (site.role === "type") return "type";

  if (site.role === "import") return site.importKind ?? "import";

  if (site.role === "ref" && site.referenceKind === "property-key")
    return "key";

  if (site.role === "ref") return site.access === "write" ? "write" : "read";

  return site.role;
}

/** Имя вызова: `new`, объект и имя. С аргументами — `foo(a, b)`. */
export function calleeText(
  site: Pick<FactSite, "isNew" | "object" | "name" | "args">,
  withArgs: boolean,
): string {
  const head = `${site.isNew ? "new " : ""}${site.object ? `${site.object}.` : ""}${site.name}`;

  if (!withArgs) return head;

  return `${head}(${(site.args ?? []).join(", ")})`;
}

/** Происхождение внешнего символа не является индексным адресом определения. */
export function libSourceText(site: Pick<FactSite, "lib">): string | undefined {
  const lib = site.lib;

  if (!lib) return undefined;

  return `source ${lib.pkg}${lib.version ? `@${lib.version}` : ""} · ${lib.name}${lib.signature ? ` · ${oneLine(lib.signature)}` : ""}${lib.symbol ? ` · ${oneLine(lib.symbol)}` : ""}`;
}

/** Упаковка списков без обрезки элементов и изменения их порядка. */

const LINE_CHARS = 120;

/** Подписи могут быть скрыты, но индексные границы групп сохраняются. */
export function siteGroupKey(site: FactSite): string {
  return JSON.stringify([
    site.parent,
    site.args,
    site.object,
    site.isNew,
    site.likely,
    site.jsxAttr,
    site.referenceKind,
    site.binding,
    site.originResolution,
    site.lib,
    site.targetCandidates,
  ]);
}

export function packItems(
  items: readonly string[],
  render: (items: readonly string[]) => string,
): string[] {
  const lines: string[] = [];
  let part: string[] = [];

  for (const item of items) {
    const next = [...part, item];

    if (part.length && render(next).length > LINE_CHARS) {
      lines.push(render(part));
      part = [];
    }

    part.push(item);
  }

  if (part.length) lines.push(render(part));

  return lines;
}

export type NamedHit = { file: string; line: number; name: string };

/** Шапка ошибки и кандидаты точки, каждый hit — строка списка. */
export function errorCard(message: string, hits?: NamedHit[]): string {
  const lines = [message];

  lines.push(
    ...cardSiteLines(
      (hits ?? []).map((h) => ({ file: h.file, line: h.line, text: h.name })),
    ),
  );

  return lines.join("\n");
}
