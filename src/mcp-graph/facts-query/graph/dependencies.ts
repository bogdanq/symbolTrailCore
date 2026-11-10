/** Исходящие связи, иерархия и граница объявления. */
import { asIndex } from "../../load";
import type {
  FactSite,
  FactsEnvelope,
  FactsQuery,
  QuerySource,
} from "../../types";
import { impactSites, importSites, parentSites } from "../sites";
import {
  attachSnippetsIndex,
  attachLib,
  capSites,
  filterTestFiles,
  finish,
  graphForRow,
  queryCap,
} from "../shared";
import { withLocated } from "./located";

export function usesQuery(src: QuerySource, q: FactsQuery): FactsEnvelope {
  if (q.via === "import") return importEnvelope(src, q);

  return withLocated(
    src,
    q,
    (located, of) => {
      const ofSymbol = located.fact?.symbol;

      const sites = ofSymbol
        ? parentSites(
            src,
            ofSymbol,
            located.repo ?? q.repo,
          )
        : [];

      return finish(
        src,
        q,
        of,
        sites,
        queryCap(q),
      );
    },
  );
}

export function importEnvelope(src: QuerySource, q: FactsQuery): FactsEnvelope {
  return withLocated(
    src,
    q,
    (located, of) => {
      const graph = graphForRow(asIndex(src), {
        file: located.fileId,
        repo: located.repo,
      });

      const sites = filterTestFiles(
        src,
        q,
        importSites(
          graph,
          located.fileId,
          located.fact?.name ?? q.symbol,
          {
            file: located.fileId,
            symbol: located.fact?.symbol,
            repo: located.repo ?? q.repo,
          },
        ),
      );

      return finish(
        src,
        q,
        of,
        sites,
        queryCap(q),
      );
    },
  );
}

function withCallees(
  src: QuerySource,
  q: FactsQuery,
  env: FactsEnvelope,
  raw: FactSite[],
  cap: number,
): FactsEnvelope {
  const { sites, truncated } = capSites(raw, cap);

  attachSnippetsIndex(
    src,
    sites,
    q.include,
  );

  attachLib(src, sites);

  if (sites.length) env.callees = sites;

  if (truncated) env.truncated = true;

  return env;
}

export function hierarchyQuery(src: QuerySource, q: FactsQuery): FactsEnvelope {
  return withLocated(
    src,
    q,
    (located, of) => {
      const cap = queryCap(q);

      const env = finish(
        src,
        q,
        of,
        filterTestFiles(
          src,
          q,
          impactSites(
            src,
            q,
            located,
          ),
        ),
        cap,
      );

      const callees = located.fact?.symbol
        ? parentSites(
            src,
            located.fact.symbol,
            located.repo ?? q.repo,
          )
        : [];

      return withCallees(
        src,
        q,
        env,
        callees,
        cap,
      );
    },
  );
}
