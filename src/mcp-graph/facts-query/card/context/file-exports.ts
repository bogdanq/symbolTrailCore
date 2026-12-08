/** Сопоставление локальных экспортов с точными и устаревшими объявлениями. */
import {
  exportDeclaration,
  type Fact,
} from "../../../../code-index/fact-graph/index.ts";
import type { ExportSite } from "../../../../code-index/file-graph/index.ts";
import { pickUniqueDecl } from "../../locate/pick.ts";

function declarationsByName(decls: readonly Fact[]): Map<string, Fact[]> {
  const byName = new Map<string, Fact[]>();

  for (const fact of decls) {
    const named = byName.get(fact.name) ?? [];
    named.push(fact);
    byName.set(fact.name, named);
  }

  return byName;
}

export function exportedDeclarations(
  file: string,
  decls: readonly Fact[],
  exports: Readonly<Record<string, ExportSite>>,
): Map<Fact, Fact> {
  const exported = new Map<Fact, Fact>();
  const exactByOffset = new Map<number, Fact | undefined>();
  let byName: Map<string, Fact[]> | undefined;

  for (const [name, site] of Object.entries(exports)) {
    if (site.file !== file) continue;

    if (site.offset != null) {
      if (!exactByOffset.has(site.offset)) {
        exactByOffset.set(site.offset, exportDeclaration(decls, site));
      }

      const exact = exactByOffset.get(site.offset);

      if (exact) exported.set(exact, exact);

      continue;
    }

    byName ??= declarationsByName(decls);

    // У старых arrow-экспортов строка binding может отличаться от строки функции.
    const named = byName.get(name) ?? [];

    const atLine = named.filter((fact) => fact.line === site.line);

    const matches = atLine.length > 0 ? atLine : named;
    const selected = pickUniqueDecl(matches.map((fact) => ({ file, fact })));

    if (selected) {
      for (const fact of matches) exported.set(fact, selected.fact);
    }
  }

  return exported;
}
