/** Маршрутизация запросов графа с единым контекстом чтения. */
import { asIndex } from "../../load";
import { exactFileToken, parseQuery } from "../../parse-query";
import {
  factToSite,
  factsFail,
  type CompactFactsEnvelope,
  type FactsEnvelope,
  type FactsQuery,
  type FullFactsEnvelope,
  type QuerySource,
} from "../../types";
import { withQueryRead } from "../../store";
import { impactSites } from "../sites";
import {
  factsOf,
  filterTestFiles,
  finish,
  graphForRepo,
  graphForRow,
  queryCap,
} from "../shared";
import { resolveQuery, withLocated } from "./located";
import { importEnvelope, usesQuery } from "./dependencies";
import { metricEnvelope } from "./metric";
import { boundaryEnvelope } from "./boundary";
import { attachGitIssue } from "./git";
import { attachSimilar } from "./similar";

function fillFromQueryString(q: FactsQuery): FactsQuery {
  if (!q.query || (q.file && q.symbol)) return q;

  const parsed = parseQuery(q.query);

  return {
    ...q,
    file: q.file ?? exactFileToken(parsed.file),
    symbol: q.symbol ?? parsed.symbol,
    repo: q.repo ?? parsed.repo,
  };
}

function graphQueryCore(src: QuerySource, filled: FactsQuery): FactsEnvelope {
  const view = filled.view ?? (filled.via === "import" ? "import" : "impact");

  if (filled.format === "boundary") return boundaryEnvelope(src, filled);

  if (filled.format === "metric") return metricEnvelope(src, filled);

  if (!filled.file && !filled.symbol) {
    return factsFail("Укажи file или symbol");
  }

  const query = { ...filled };

  if (view === "find") return resolveQuery(src, query);

  if (view === "import") return importEnvelope(src, query);

  if (view === "depends") return usesQuery(src, query);

  return withLocated(
    src,
    query,
    (located, of) => {
      if (view === "file") {
        const graph = graphForRow(asIndex(src), {
          file: located.fileId,
          repo: located.repo,
        });

        const raw = factsOf(graph, located.fileId).map((f) =>
          factToSite(
            located.fileId,
            f,
            undefined,
            located.repo ?? graph.repo,
          ),
        );

        return finish(
          src,
          query,
          of,
          raw,
          queryCap(filled),
        );
      }

      const cap = queryCap(filled);

      const raw = impactSites(
        src,
        query,
        located,
      );

      return finish(
        src,
        query,
        of,
        filterTestFiles(
          src,
          query,
          raw,
        ),
        cap,
      );
    },
  );
}

export function graphQuery(
  src: QuerySource,
  q: FactsQuery & { format: "compact" },
): CompactFactsEnvelope;

export function graphQuery(
  src: QuerySource,
  q: FactsQuery & { format?: Exclude<FactsQuery["format"], "compact"> },
): FullFactsEnvelope;

export function graphQuery(src: QuerySource, q: FactsQuery): FactsEnvelope;

export function graphQuery(src: QuerySource, q: FactsQuery): FactsEnvelope {
  return withQueryRead(() => {
    const filled = fillFromQueryString(q);
    const index = asIndex(src);
    const env = graphQueryCore(src, filled);
    const gitGraph = graphForRepo(index, env.of?.repo);

    return attachSimilar(
      src,
      gitGraph,
      filled,
      attachGitIssue(
        gitGraph,
        filled,
        env,
      ),
    );
  });
}
