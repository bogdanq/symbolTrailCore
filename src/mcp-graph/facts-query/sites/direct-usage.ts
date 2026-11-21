/** Прямые места использования и вложенные места фактов. */
import { asIndex } from "../../load";
import {
  factsByOrigin,
  factsByBinding,
  factsByOverrides,
  factsByParent,
} from "../../store";
import { factToSite, type FactSite, type QuerySource } from "../../types";
import { capSites, graphForRow } from "../shared";
import { importSites } from "./import-sites";

export function usedBySites(
  src: QuerySource,
  of: { file: string; name: string; symbol?: string; repo?: string },
  options?: { includeImports: boolean },
): FactSite[] {
  const index = asIndex(src);
  const sites: FactSite[] = [];

  for (const row of factsByOrigin(src, { symbol: of.symbol, repo: of.repo })) {
    if (row.fact.role === "decl") continue;

    sites.push(
      factToSite(
        row.file,
        row.fact,
        undefined,
        row.repo,
      ),
    );
  }

  for (const row of factsByBinding(src, { symbol: of.symbol, repo: of.repo })) {
    sites.push(
      factToSite(
        row.file,
        row.fact,
        undefined,
        row.repo,
      ),
    );
  }

  if (of.symbol) {
    for (const row of factsByOverrides(
      src,
      of.symbol,
      of.repo,
    )) {
      sites.push(
        factToSite(
          row.file,
          row.fact,
          undefined,
          row.repo,
        ),
      );
    }
  }

  if (options?.includeImports === false) return capSites(sites, Infinity).sites;

  const home = graphForRow(index, { file: of.file, repo: of.repo });

  const repoOk =
    (home.repo ?? "") === (of.repo ?? "") ||
    (!home.repo && home.sql?.repo === of.repo);

  if (home.fileMap[of.file] && repoOk) {
    sites.push(
      ...importSites(
        home,
        of.file,
        of.name,
        of,
      ),
    );
  }

  return capSites(sites, Infinity).sites;
}

export function parentSites(
  src: QuerySource,
  ofSymbol: string,
  ofRepo?: string,
): FactSite[] {
  return factsByParent(
    src,
    ofSymbol,
    ofRepo,
  ).map((row) =>
    factToSite(
      row.file,
      row.fact,
      undefined,
      row.repo,
    ),
  );
}
