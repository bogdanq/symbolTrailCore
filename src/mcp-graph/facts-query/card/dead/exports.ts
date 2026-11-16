/** Экспорт и его объявление имеют независимые причины попадания в каталог. */
import type { QuerySource } from "../../../types.ts";
import { usageCounts } from "../../shared.ts";
import { usedBySites } from "../../sites/used-by.ts";
import { unusedDeclarationFilter } from "../../sites/unused/declarations.ts";
import type { ImportUsageReader } from "./import-usage.ts";
import {
  DEAD_KIND,
  DEAD_REASON,
  DEAD_UNCERTAINTY,
  type DeadHit,
  type PreparedDeadModule,
  type PreparedExport,
} from "./types.ts";

function exportUsage(
  src: QuerySource,
  module: PreparedDeadModule,
  { site, declaration, consumers }: PreparedExport,
  importsUsed: ImportUsageReader,
) {
  const repo = module.graph.repo;

  const target = declaration
    ? { file: site.file, symbol: declaration.symbol, repo }
    : undefined;

  const imports = consumers.filter((consumer) => importsUsed(consumer, target));

  const uses = declaration
    ? usedBySites(
        src,
        {
          file: site.file,
          name: declaration.name,
          symbol: declaration.symbol,
          repo,
        },
        { includeImports: false },
      ).filter((use) => use.role !== "import")
    : [];

  const external = uses.filter(
    (use) => use.file !== site.file || use.repo !== repo,
  );

  return {
    imports: usageCounts(src, imports),
    uses,
    external: usageCounts(src, external),
  };
}

function exportLine(
  { id, graph }: PreparedDeadModule,
  { name, site }: PreparedExport,
): number {
  if (site.file === id) return site.line;

  return (
    graph.fileMap[id]?.out.find(
      (edge) =>
        edge.kind === "reexport" &&
        (edge.specifiers.includes(name) || edge.specifiers.includes("*")),
    )?.line ?? 1
  );
}

export function unusedExports(
  src: QuerySource,
  module: PreparedDeadModule,
  importsUsed: ImportUsageReader,
): DeadHit[] {
  const { id, graph } = module;
  const isCandidate = unusedDeclarationFilter(module.declarations);
  const rows: DeadHit[] = [];

  for (const exported of module.exports) {
    const { name, site, declaration } = exported;

    const counts = exportUsage(
      src,
      module,
      exported,
      importsUsed,
    );

    if (counts.imports.prod > 0 || counts.external.prod > 0) continue;

    rows.push({
      file: id,
      line: exportLine(module, exported),
      role: DEAD_KIND.export,
      name,
      repo: graph.repo,
      symbol: site.file === id ? declaration?.symbol : undefined,
      reason:
        counts.imports.test > 0
          ? DEAD_REASON.testOnly
          : DEAD_REASON.unusedExport,
      uncertainty: declaration ? undefined : DEAD_UNCERTAINTY.exportResolution,
    });

    if (
      declaration &&
      site.file === id &&
      isCandidate(declaration) &&
      usageCounts(src, counts.uses).prod === 0
    )
      rows.push({
        file: id,
        line: declaration.line,
        role: DEAD_KIND.declaration,
        name: declaration.name,
        symbol: declaration.symbol,
        repo: graph.repo,
        reason: DEAD_REASON.noUsages,
      });
  }

  return rows;
}
