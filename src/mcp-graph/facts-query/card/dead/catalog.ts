/** Классификация существующего unused-каталога и добавление файлов/экспортов. */
import type { QuerySource } from "../../../types.ts";
import type { ResolvedFile } from "../../shared.ts";
import { collectUnusedCatalog } from "../../sites/unused/model.ts";
import { catalogDeclarations } from "./declarations.ts";
import { unusedModules } from "./modules.ts";
import { DEAD_KIND, DEAD_REASON, type DeadHit } from "./types.ts";

export type { DeadHit } from "./types.ts";

export function collectDeadCatalog(src: QuerySource, files: ResolvedFile[]) {
  const catalog = collectUnusedCatalog(src, files);

  const modules = unusedModules(src, files);

  const declarationOf = catalogDeclarations(src, catalog.hits);

  const rows = catalog.hits.map((hit): DeadHit => {
    const fact = declarationOf(hit)?.fact;

    return fact?.importBinding
      ? { ...hit, role: DEAD_KIND.import, reason: DEAD_REASON.unusedBinding }
      : { ...hit, role: DEAD_KIND.declaration, reason: DEAD_REASON.noUsages };
  });

  const key = (row: DeadHit) =>
    JSON.stringify([row.repo, row.file, row.role, row.name, row.symbol]);

  const findings = new Map(rows.map((row) => [key(row), row]));

  for (const row of modules) findings.set(key(row), row);

  const all = [...findings.values()];

  const kinds = { file: 0, export: 0, import: 0, decl: 0 };

  for (const row of all) kinds[row.role]++;

  return {
    rows: all,
    counts: { prod: all.length, test: catalog.counts.test },
    kinds,
  };
}
