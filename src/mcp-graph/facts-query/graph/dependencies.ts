/** Исходящие связи и граница объявления. */
import { asIndex } from "../../load";
import type { FactsEnvelope, FactsQuery, QuerySource } from "../../types";
import { importSites, parentSites } from "../sites";
import { filterTestFiles, finish, graphForRow, queryCap } from "../shared";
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
