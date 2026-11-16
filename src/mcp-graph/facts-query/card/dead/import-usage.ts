/** Использование import binding проверяется отдельно от наличия import-ребра. */
import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import { asIndex } from "../../../load.ts";
import { exportDeclarationsOf } from "../../../store/index.ts";
import type { FactSite, QuerySource } from "../../../types.ts";
import { graphForRow, isTestFile, usageCounts } from "../../shared.ts";
import { usedBySites } from "../../sites/used-by.ts";

export type ImportUsageReader = (
  site: FactSite,
  target?: FactSite["origin"],
) => boolean;

function matchesImport(
  fact: Fact,
  site: FactSite,
  target: FactSite["origin"] | undefined,
  repo: string | undefined,
): boolean {
  return !!(
    fact.importBinding &&
    (fact.importBinding.importedName === site.name ||
      fact.importBinding.importedName === "*") &&
    (!target?.symbol ||
      !fact.origin?.symbol ||
      (fact.origin.symbol === target.symbol &&
        fact.origin.file === target.file &&
        (fact.origin.repo ?? repo) === (target.repo ?? repo))) &&
    (site.line == null || fact.line === site.line)
  );
}

export function importUsage(src: QuerySource): ImportUsageReader {
  const index = asIndex(src);
  const checked = new Map<string, boolean>();
  const bindingFiles = new Map<string, Fact[]>();

  return (site, target) => {
    const graph = graphForRow(index, site);
    const fileKey = JSON.stringify([graph.repo, site.file]);
    let imports = bindingFiles.get(fileKey);

    if (!imports) {
      imports = exportDeclarationsOf(graph, site.file).filter(
        (fact) => fact.importBinding,
      );

      bindingFiles.set(fileKey, imports);
    }

    const bindings = imports.filter((fact) =>
      matchesImport(
        fact,
        site,
        target,
        graph.repo,
      ),
    );

    // Для старого индекса отсутствие binding не доказывает отсутствие использования.
    if (bindings.length === 0) return true;

    return bindings.some((fact) => {
      const key = JSON.stringify([graph.repo, site.file, fact.symbol]);
      const cached = checked.get(key);

      if (cached != null) return cached;

      const uses = usedBySites(
        src,
        {
          file: site.file,
          name: fact.name,
          symbol: fact.symbol,
          repo: graph.repo,
        },
        { includeImports: false },
      ).filter((use) => use.role !== "import");

      const counts = usageCounts(src, uses);

      const used =
        counts.prod > 0 || (isTestFile(graph, site.file) && counts.test > 0);

      checked.set(key, used);

      return used;
    });
  };
}
