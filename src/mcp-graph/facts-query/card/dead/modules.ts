/** Файловые и экспортные кандидаты используют существующие обратные связи. */
import { asIndex } from "../../../load.ts";
import type { QuerySource } from "../../../types.ts";
import { graphForRow, isTestFile, type ResolvedFile } from "../../shared.ts";
import { usedBySites } from "../../sites/used-by.ts";
import { unusedExports } from "./exports.ts";
import { importUsage } from "./import-usage.ts";
import { prepareDeadModules } from "./prefetch.ts";
import {
  DEAD_KIND,
  DEAD_REASON,
  DEAD_UNCERTAINTY,
  type DeadHit,
  type PreparedDeadModule,
} from "./types.ts";

function unusedFile(
  src: QuerySource,
  { id, graph, imported, declarations }: PreparedDeadModule,
): DeadHit | undefined {
  const index = asIndex(src);
  const node = graph.fileMap[id];

  if (!node || isTestFile(graph, id) || imported) return;

  const referenced = declarations.some((fact) =>
    usedBySites(src, {
      file: id,
      name: fact.name,
      symbol: fact.symbol,
      repo: graph.repo,
    }).some(
      (site) =>
        (site.file !== id || site.repo !== graph.repo) &&
        !isTestFile(graphForRow(index, site), site.file),
    ),
  );

  if (referenced) return;

  return {
    file: id,
    line: 1,
    role: DEAD_KIND.file,
    name: id,
    repo: graph.repo,
    reason: node.in.length ? DEAD_REASON.testOnly : DEAD_REASON.noImporters,
    uncertainty: DEAD_UNCERTAINTY.entryPoint,
  };
}

export function unusedModules(
  src: QuerySource,
  files: readonly ResolvedFile[],
): DeadHit[] {
  const importsUsed = importUsage(src);
  const rows: DeadHit[] = [];
  const modules = prepareDeadModules(src, files);

  for (const file of modules) {
    const candidate = unusedFile(src, file);

    if (candidate) rows.push(candidate);

    for (const row of unusedExports(
      src,
      file,
      importsUsed,
    ))
      rows.push(row);
  }

  return rows;
}
