/** Циклы импортов внутри снимков и между репозиториями. */
import { asIndex, graphsForRepo } from "../load";
import { federatedCycleEdges } from "./federated-cycles";
import { importCycleEdges } from "./file-cycles";
import { repoCycleEdges } from "./repo-cycles";
import type { FederatedCycleEdge } from "./types";
import { fileNear, resolveFileHits, resolveFileId } from "../point";
import {
  FACTS_CAP,
  factsFail,
  type FactSite,
  type FullFactsEnvelope,
  type QuerySource,
} from "../types";

function cycleEnvelope(
  edges: readonly FederatedCycleEdge[],
  limit: number | undefined,
  repo?: string,
): FullFactsEnvelope {
  const cap = limit ?? FACTS_CAP;
  const sliced = edges.slice(0, cap);
  const fileIds = new Set<string>();

  const sites: FactSite[] = sliced.map((edge) => {
    const site: FactSite = { file: edge.from, role: "import", name: edge.to };
    const siteRepo = repo ?? edge.fromRepo;

    if (edge.line != null) site.line = edge.line;

    if (siteRepo) site.repo = siteRepo;

    if (edge.toRepo && edge.toRepo !== edge.fromRepo)
      site.origin = { file: edge.to, repo: edge.toRepo };

    fileIds.add(edge.from);
    fileIds.add(edge.to);

    return site;
  });

  const files = [...fileIds].sort();

  return {
    count: sites.length,
    total: edges.length,
    sites,
    ...(files.length ? { files } : {}),
    ...(sites.length ? { why: { reason: "cycle" as const } } : {}),
    ...(edges.length > cap ? { truncated: true } : {}),
  };
}

export function importCyclesQuery(
  src: QuerySource,
  q: { file?: string; limit?: number; repo?: string },
): FullFactsEnvelope {
  const index = asIndex(src);

  if (q.repo || index.graphs.length === 1) {
    const graph = graphsForRepo(index, q.repo)[0];

    if (!graph) return factsFail(`Репо не найден: ${q.repo}`);

    let startId: string | undefined;

    if (q.file) {
      const fileId = resolveFileId(graph.fileMap, q.file);

      if (!fileId) {
        return factsFail(`Файл не найден: ${q.file}`, {
          near: fileNear(graph.fileMap, q.file),
        });
      }

      startId = fileId;
    }

    return cycleEnvelope(
      importCycleEdges(
        graph.fileMap,
        startId,
        graph.repo ?? graph.sql?.repo,
      ),
      q.limit,
      graph.repo,
    );
  }

  const hits = q.file ? resolveFileHits(index, q.file) : [];

  if (q.file && hits.length === 0) {
    const near = index.graphs
      .flatMap((g) => fileNear(g.fileMap, q.file!))
      .slice(0, 5);

    return factsFail(`Файл не найден: ${q.file}`, { near });
  }

  const startKeys = new Set(
    hits.map((h) => `${h.graph.repo ?? h.graph.sql?.repo ?? ""}\0${h.fileId}`),
  );

  const entries = index.graphs.map((g) => ({
    repo: g.repo ?? g.sql?.repo,
    fileMap: g.fileMap,
  }));

  const edges = federatedCycleEdges(entries, q.file ? startKeys : undefined);

  return cycleEnvelope(edges, q.limit);
}

/** Циклы снимков: рёбра репо-графа (`meta.roots[].out`) внутри SCC. Ответ полный. */
export function repoCyclesQuery(src: QuerySource): FullFactsEnvelope {
  const index = asIndex(src);
  const edges = repoCycleEdges(index.meta.roots ?? []);

  const sites: FactSite[] = edges.map((e) => ({
    file: e.from,
    role: "import",
    name: e.to,
    repo: e.from,
  }));

  return {
    count: sites.length,
    total: edges.length,
    sites,
    ...(sites.length ? { why: { reason: "cycle" as const } } : {}),
  };
}
