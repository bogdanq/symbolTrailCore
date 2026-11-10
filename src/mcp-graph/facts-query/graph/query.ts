/** Маршрутизация запросов графа с единым контекстом чтения. */
import { asIndex } from "../../load";
import { exactFileToken, parseQuery } from "../../parse-query";
import {
  FRAME_CAP,
  factToSite,
  factsFail,
  type FactsEnvelope,
  type FactsQuery,
  type QuerySource,
} from "../../types";
import { withQueryRead } from "../../store";
import { finishUnusedSymbol, impactSites, unusedCatalogQuery } from "../sites";
import {
  factsOf,
  filterTestFiles,
  finish,
  graphForRepo,
  graphForRow,
  queryCap,
} from "../shared";
import { resolveQuery, withLocated } from "./located";
import { hierarchyQuery, importEnvelope, usesQuery } from "./dependencies";
import { filesImpactQuery, skeletonEnvelope } from "./files";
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

  if (filled.format === "skeleton")
    return skeletonEnvelope(
      src,
      filled,
      view,
    );

  if (filled.format === "metric") return metricEnvelope(src, filled);

  if (view === "unused" && !filled.symbol && filled.line == null) {
    return unusedCatalogQuery(src, filled);
  }

  if (!filled.files?.length && !filled.file && !filled.symbol) {
    return factsFail("Укажи file, symbol или files");
  }

  if (
    view === "impact" &&
    filled.file == null &&
    !filled.symbol &&
    filled.line == null &&
    (filled.files?.length ?? 0) > 1
  ) {
    return filesImpactQuery(src, filled);
  }

  const file = filled.file ?? filled.files?.[0];
  const query = { ...filled, file };

  if (view === "find") return resolveQuery(src, query);

  if (view === "neighbors") return frameQuery(src, query);

  if (view === "import") return importEnvelope(src, query);

  if (view === "depends") return usesQuery(src, query);

  if (view === "hierarchy") return hierarchyQuery(src, query);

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

      if (view === "unused")
        return finishUnusedSymbol(
          src,
          query,
          of,
          raw,
          cap,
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

export function frameQuery(src: QuerySource, q: FactsQuery): FactsEnvelope {
  return graphQuery(src, {
    ...q,
    view: undefined,
    via: undefined,
    cap: Math.min(q.cap ?? FRAME_CAP, FRAME_CAP),
    limit: Math.min(q.limit ?? FRAME_CAP, FRAME_CAP),
  });
}
