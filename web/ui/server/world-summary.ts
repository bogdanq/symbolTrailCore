import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { Page } from "../src/api/common/types.ts";
import type { RepoCount, WorldSummary } from "../src/api/worlds/types.ts";
import { cycleComponentGroups } from "../src/shared/utils/cycles.ts";
import { nodeId } from "../src/shared/utils/node-id.ts";
import type { PageQuery } from "./page.ts";

export type FileGraphEdge = {
  repo: string;
  file: string;
  toRepo: string;
  toFile: string;
};

export function readGraphEdges(
  db: IndexDb,
  hideTest: boolean,
): FileGraphEdge[] {
  return db
    .prepare<[number], FileGraphEdge>(
      `
    SELECT DISTINCT e.repo, e.from_file AS file, COALESCE(e.to_repo, e.repo) AS toRepo, e.to_file AS toFile
    FROM file_edge e JOIN file f ON f.repo = e.repo AND f.id = e.from_file
    JOIN file t ON t.repo = COALESCE(e.to_repo, e.repo) AND t.id = e.to_file
    WHERE (? = 0 OR (f.tag IS NOT 'test' AND t.tag IS NOT 'test'))
    ORDER BY e.repo, e.from_file, toRepo, e.to_file
  `,
    )
    .all(Number(hideTest));
}

export function readCycleCounts(db: IndexDb, hideTest: boolean) {
  const edges = readGraphEdges(db, hideTest);
  const local = new Map<string, { from: string; to: string }[]>();

  const federated = edges.map((edge) => {
    if (edge.repo === edge.toRepo) {
      const list = local.get(edge.repo) ?? [];
      list.push({ from: edge.file, to: edge.toFile });
      local.set(edge.repo, list);
    }

    return {
      from: nodeId(edge.repo, edge.file),
      to: nodeId(edge.toRepo, edge.toFile),
    };
  });

  const byRepo: RepoCount[] = [];
  let inside = 0;

  for (const [repo, graph] of local) {
    const count = cycleComponentGroups(graph).length;

    if (count > 0) byRepo.push({ repo, count });

    inside += count;
  }

  const repoOf = new Map<string, string>();

  for (const edge of edges) {
    repoOf.set(nodeId(edge.repo, edge.file), edge.repo);
    repoOf.set(nodeId(edge.toRepo, edge.toFile), edge.toRepo);
  }

  let cross = 0;

  for (const group of cycleComponentGroups(federated)) {
    if (new Set(group.map((id) => repoOf.get(id))).size > 1) cross += 1;
  }

  return { byRepo, inside, cross };
}

export function readWorldSummary(
  db: IndexDb,
  kind: string,
  hideTest: boolean,
): WorldSummary {
  if (kind === "cycles") {
    const cycles = readCycleCounts(db, hideTest);

    return {
      total: cycles.inside,
      repositories: cycles.byRepo.length,
      inside: cycles.inside,
      cross: cycles.cross,
    };
  }

  const count = db
    .prepare<[number], { total: number; repositories: number }>(
      `
    SELECT COUNT(*) AS total, COUNT(DISTINCT repo) AS repositories FROM file WHERE (? = 0 OR tag IS NOT 'test')
  `,
    )
    .get(Number(hideTest));

  if (!count) throw new Error("count");

  return { ...count, inside: 0, cross: 0 };
}

export function readWorldCounts(
  db: IndexDb,
  kind: string,
  hideTest: boolean,
  query: PageQuery,
): Page<RepoCount> {
  const source: Record<string, string | number> =
    kind === "cycles"
      ? { counts: JSON.stringify(readCycleCounts(db, hideTest).byRepo) }
      : { hidden: Number(hideTest) };

  const cte =
    kind === "cycles"
      ? `WITH counts AS (SELECT json_extract(value, '$.repo') AS repo,
        json_extract(value, '$.count') AS count FROM json_each(:counts))`
      : `WITH counts AS (SELECT repo, COUNT(*) AS count FROM file
        WHERE (:hidden = 0 OR tag IS NOT 'test') GROUP BY repo)`;

  const count = db
    .prepare<typeof source, { n: number }>(
      `${cte} SELECT COUNT(*) AS n FROM counts`,
    )
    .get(source);

  if (!count) throw new Error("count");

  const items = db
    .prepare<typeof source & { limit: number; offset: number }, RepoCount>(
      `
    ${cte} SELECT repo, count FROM counts ORDER BY count DESC, repo LIMIT :limit OFFSET :offset
  `,
    )
    .all({
      ...source,
      limit: query.pageSize,
      offset: Math.min(query.page * query.pageSize, Number.MAX_SAFE_INTEGER),
    });

  return { items, total: count.n, page: query.page, pageSize: query.pageSize };
}
