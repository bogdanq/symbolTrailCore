/** Подготовка только объявлений и связей, которые проверяет каталог dead. */
import { asIndex } from "../../../load.ts";
import {
  exportDeclarationsOf,
  prefetchFileDeclarations,
  prefetchRelations,
} from "../../../store/index.ts";
import type { QuerySource } from "../../../types.ts";
import { graphForRow, isTestFile, type ResolvedFile } from "../../shared.ts";
import { importSites } from "../../sites/import-sites.ts";
import { exportedDeclarations } from "../callers/file-exports.ts";
import type { PreparedDeadModule, PreparedExport } from "./types.ts";

export type { PreparedDeadModule } from "./types.ts";

function moduleExports({ id, graph }: ResolvedFile): PreparedExport[] {
  return Object.entries(graph.fileMap[id]?.exports ?? {}).map(
    ([name, site]) => {
      const [declaration] = exportedDeclarations(
        site.file,
        exportDeclarationsOf(graph, site.file),
        { [name]: site },
      ).values();

      const consumers = declaration
        ? importSites(
            graph,
            site.file,
            declaration.name,
            { file: site.file, symbol: declaration.symbol, repo: graph.repo },
          )
        : importSites(
            graph,
            id,
            name,
          );

      return { name, site, declaration, consumers };
    },
  );
}

export function prepareDeadModules(
  src: QuerySource,
  files: readonly ResolvedFile[],
): PreparedDeadModule[] {
  const index = asIndex(src);

  const selected = files.filter(
    ({ id, graph }) => graph.fileMap[id] && !isTestFile(graph, id),
  );

  prefetchFileDeclarations(
    src,
    selected.flatMap(({ id, graph }) => [
      { file: id, repo: graph.repo },
      ...Object.values(graph.fileMap[id]?.exports ?? {}).map((site) => ({
        file: site.file,
        repo: graph.repo,
      })),
    ]),
  );

  const modules = selected.map((file) => ({
    ...file,
    declarations: exportDeclarationsOf(file.graph, file.id),
    imported: (file.graph.fileMap[file.id]?.in ?? []).some(
      (edge) =>
        !isTestFile(
          graphForRow(index, {
            file: edge.from,
            repo: edge.repo ?? file.graph.repo,
          }),
          edge.from,
        ),
    ),
    exports: moduleExports(file),
  }));

  prefetchModuleRelations(src, modules);

  return modules;
}

function prefetchModuleRelations(
  src: QuerySource,
  modules: readonly PreparedDeadModule[],
): void {
  const index = asIndex(src);

  const consumers = modules.flatMap((module) =>
    module.exports.flatMap((item) => item.consumers),
  );

  const importerFiles = [
    ...new Map(
      consumers.map((site) => [JSON.stringify([site.repo, site.file]), site]),
    ).values(),
  ];

  prefetchFileDeclarations(src, importerFiles);

  const targets = modules.flatMap((module) =>
    [
      ...module.exports.flatMap((item) =>
        item.declaration ? [item.declaration] : [],
      ),
      ...(!module.imported ? module.declarations : []),
    ].map((fact) => ({ symbol: fact.symbol, repo: module.graph.repo })),
  );

  for (const consumer of importerFiles) {
    const graph = graphForRow(index, consumer);

    for (const fact of exportDeclarationsOf(graph, consumer.file)) {
      if (fact.importBinding)
        targets.push({ symbol: fact.symbol, repo: graph.repo });
    }
  }

  prefetchRelations(src, targets);
}
