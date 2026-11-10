/** Сценарий поиска влияния объявления или экспортов файла. */
import { asIndex } from "../../load";
import type { FactSite, FactsQuery, GraphData, QuerySource } from "../../types";
import { type Located, preferDecl } from "../locate";
import { capSites, declsNamed, graphForRow } from "../shared";
import { usedBySites } from "./direct-usage";
import { bindingUsedBy, type BindingUsageReader } from "./binding-usage";
import { typeMemberUsedBy, typePassThroughUsedBy } from "./type-usage";
import { importSites } from "./import-sites";

function exportNamesOf(graph: GraphData, fileId: string): string[] {
  const node = graph.fileMap[fileId];

  if (!node) return [];

  const defining = Object.entries(node.exports)
    .filter(([, site]) => site.file === fileId)
    .map(([name]) => name);

  return defining.length > 0 ? defining : Object.keys(node.exports);
}

export function fileImpactSites(
  src: QuerySource,
  fileId: string,
  repo?: string,
): FactSite[] {
  const index = asIndex(src);
  const graph = graphForRow(index, { file: fileId, repo });

  const raw = importSites(graph, fileId).filter((site) => site.sideEffect);

  for (const name of exportNamesOf(graph, fileId)) {
    const definingFile = graph.fileMap[fileId]?.exports[name]?.file ?? fileId;

    const hit = preferDecl(
      declsNamed(
        graph,
        name,
        definingFile,
      ),
    );

    const ofRepo = repo ?? graph.repo;

    raw.push(
      ...usedBySites(src, {
        file: fileId,
        name,
        symbol: hit?.fact.symbol,
        repo: ofRepo,
      }),
    );

    if (hit?.fact.declKind === "type" && hit.fact.symbol) {
      raw.push(
        ...typeMemberUsedBy(
          src,
          hit.fact.symbol,
          ofRepo,
        ),
      );

      raw.push(
        ...typePassThroughUsedBy(
          src,
          hit.fact.symbol,
          name,
          ofRepo,
        ),
      );
    }
  }

  return raw;
}

export function impactSites(
  src: QuerySource,
  q: FactsQuery,
  located: Extract<Located, { fileId: string }>,
  bindings?: BindingUsageReader,
): FactSite[] {
  const name = located.fact?.name ?? q.symbol ?? located.name;

  if (located.fact || q.symbol) {
    const sites = usedBySites(src, {
      file: located.fileId,
      name,
      symbol: located.fact?.symbol,
      repo: located.repo ?? q.repo,
    });

    if (located.fact?.symbol) {
      const target = {
        symbol: located.fact.symbol,
        repo: located.repo ?? q.repo,
      };

      sites.push(
        ...(bindings
          ? bindings(target)
          : bindingUsedBy(
              src,
              target.symbol,
              target.repo,
            )),
      );
    }

    if (located.fact?.declKind === "type" && located.fact.symbol) {
      sites.push(
        ...typeMemberUsedBy(
          src,
          located.fact.symbol,
          located.repo ?? q.repo,
        ),
      );

      sites.push(
        ...typePassThroughUsedBy(
          src,
          located.fact.symbol,
          located.fact.name,
          located.repo ?? q.repo,
        ),
      );
    }

    return capSites(sites, Infinity).sites;
  }

  return fileImpactSites(
    src,
    located.fileId,
    located.repo ?? q.repo,
  );
}
