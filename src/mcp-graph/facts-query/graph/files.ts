/** Влияние набора файлов и заголовки объявлений файла. */
import { asIndex } from "../../load";
import type { FactsEnvelope, FactsQuery, QuerySource, View } from "../../types";
import { fileImpactSites } from "../sites";
import {
  factsOf,
  filterTestFiles,
  finish,
  graphForRow,
  queryCap,
  queryFileIds,
} from "../shared";
import { withLocated } from "./located";

export function filesImpactQuery(
  src: QuerySource,
  q: FactsQuery,
): FactsEnvelope {
  const resolved = queryFileIds(src, q);

  if ("error" in resolved) return resolved.error;

  const raw = resolved.files.flatMap(({ id, graph }) =>
    fileImpactSites(
      src,
      id,
      graph.repo,
    ),
  );

  return finish(
    src,
    q,
    undefined,
    filterTestFiles(
      src,
      q,
      raw,
    ),
    queryCap(q),
  );
}

function declHeaders(
  facts: { role: string; name: string; line: number; signature?: string }[],
): { name: string; line: number; signature?: string }[] {
  const decls: { name: string; line: number; signature?: string }[] = [];

  for (const fact of facts) {
    if (fact.role !== "decl") continue;

    const row: { name: string; line: number; signature?: string } = {
      name: fact.name,
      line: fact.line,
    };

    if (fact.signature) row.signature = fact.signature;

    decls.push(row);
  }

  return decls;
}

/** Только `view: "file"`. Другой view не превращает callers в decls и не идёт в finish. */
export function skeletonEnvelope(
  src: QuerySource,
  filled: FactsQuery,
  view: View,
): FactsEnvelope {
  const file = filled.file ?? filled.files?.[0];
  const query = { ...filled, file };

  return withLocated(
    src,
    query,
    (located, of) => {
      if (view !== "file") return { of, count: 0, sites: [] };

      const graph = graphForRow(asIndex(src), {
        file: located.fileId,
        repo: located.repo,
      });

      const decls = declHeaders(factsOf(graph, located.fileId));

      return { of, count: decls.length, sites: [], decls };
    },
  );
}
