/** Полные входящие связи и тело цели для context и его метрик. */
import type { LibCard } from "../../../code-index/fact-graph";
import { factsByLibrary } from "../../store";
import { factToSite, type FactsQuery, type QuerySource } from "../../types";
import { ofFromLocated } from "../locate";
import { impactSites, parentSites } from "../sites";
import { reexportSites } from "../sites/reexports";
import { capSites } from "../shared";
import type { CallerPoint } from "./caller-address";

export function callerSites(
  src: QuerySource,
  query: FactsQuery,
  located: CallerPoint,
  library: LibCard | undefined,
) {
  const { sites, note } = incomingSites(
    src,
    query,
    located,
    library,
  );

  const symbol = library ? undefined : located.fact?.symbol;

  const body = symbol
    ? parentSites(
        src,
        symbol,
        located.repo ?? query.repo,
      )
    : [];

  return { sites, body, note };
}

export function incomingSites(
  src: QuerySource,
  query: FactsQuery,
  located: CallerPoint,
  library: LibCard | undefined,
) {
  const reexports = library
    ? { sites: [], note: undefined }
    : reexportSites(src, ofFromLocated(located));

  const direct = library
    ? factsByLibrary(
        src,
        library,
        located.repo ?? query.repo,
      ).map((row) =>
        factToSite(
          row.file,
          row.fact,
          undefined,
          row.repo,
        ),
      )
    : impactSites(
        src,
        query,
        located,
      );

  const sites = capSites([...direct, ...reexports.sites], Infinity).sites;

  return { sites, note: reexports.note };
}
