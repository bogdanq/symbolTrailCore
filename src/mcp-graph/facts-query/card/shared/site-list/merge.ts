/** Объединение одинаковых мест и имён внутри одного сниппета. */
import type { SitePrint } from "./types.ts";

type NamedColumn = { name: string; column?: number };

type MergeGroup = {
  row: SitePrint;
  parts: NamedColumn[];
  names: Set<string>;
};

/** `a.b` в сниппете склеивается точкой, остальные имена — пробелом. */
function joinSiteNames(names: string[], snippet: string): string {
  const out: string[] = [];
  let i = 0;

  while (i < names.length) {
    const here = names[i]!;
    const next = names[i + 1];

    if (next && snippet.includes(`${here}.${next}`)) {
      out.push(`${here}.${next}`);
      i += 2;
    }

    else {
      out.push(here);
      i += 1;
    }
  }

  return out.join(" ");
}

/** Имена одной строки слева направо. Колонка результата — левый ident. */
export function joinByColumn(
  parts: readonly NamedColumn[],
  snippet: string,
): { name: string; column?: number } {
  const ordered = [...parts].sort((a, b) => {
    if (a.column == null && b.column == null) return 0;

    if (a.column == null) return 1;

    if (b.column == null) return -1;

    return a.column - b.column;
  });

  return {
    name: joinSiteNames(
      ordered.map((part) => part.name),
      snippet,
    ),
    column: ordered.find((part) => part.column != null)?.column,
  };
}

export function mergeSites(sites: SitePrint[]): SitePrint[] {
  const out: SitePrint[] = [];
  const at = new Map<string, MergeGroup>();
  const seen = new Set<string>();

  for (const site of sites) {
    const snippet = site.snippet?.trim() ?? "";

    if (!snippet || site.line == null) {
      const sig = JSON.stringify([
        site.line,
        site.column,
        site.role,
        site.name,
        site.parent,
        site.groupKey,
        site.form,
        site.occurrence,
        site.range,
        site.mark,
        site.source,
      ]);

      if (seen.has(sig)) continue;

      seen.add(sig);
      out.push(site);
      continue;
    }

    const key = JSON.stringify([
      site.line,
      site.role,
      snippet,
      site.occurrence,
      site.range,
      site.parentKey ?? site.parent,
      site.source,
    ]);

    const prev = at.get(key);

    if (!prev) {
      const row = { ...site, snippet };

      at.set(key, {
        row,
        parts: [{ name: site.name, column: site.column }],
        names: new Set([site.name]),
      });

      out.push(row);
      continue;
    }

    if (!prev.names.has(site.name)) {
      prev.names.add(site.name);
      prev.parts.push({ name: site.name, column: site.column });
    }
  }

  for (const group of at.values()) mergeGroupNames(group);

  return out;
}

function mergeGroupNames(group: MergeGroup): void {
  if (group.parts.length < 2) return;

  const joined = joinByColumn(group.parts, group.row.snippet ?? "");
  group.row.name = joined.name;

  if (joined.column != null) group.row.column = joined.column;
}
