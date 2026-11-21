import { readItem } from "../common/pages";
import { getJson } from "../common/request";
import { queryUrl } from "../common/url";
import { isGraphPage, isNodeDetail } from "./handlers";
import type { GraphPage, GraphQuery, NodeDetail } from "./types";

export async function fetchGraph(
  world: string,
  query: GraphQuery,
  signal?: AbortSignal,
): Promise<GraphPage> {
  const params = new URLSearchParams({
    kind: query.kind,
    repo: query.repo ?? "",
    file: query.file ?? "",
    symbol: query.symbol ?? "",
    prefix: query.prefix ?? "",
    test: query.hideTest ? "0" : "1",
  });

  return readItem(
    await getJson(
      queryUrl(
        world,
        "graph",
        params,
      ),
      signal,
    ),
    isGraphPage,
  );
}

export async function fetchNode(
  world: string,
  repo: string,
  id: string,
  prefix?: string,
): Promise<NodeDetail> {
  const params = new URLSearchParams({ repo, id });

  if (prefix !== undefined && id.startsWith("dir/"))
    params.set("prefix", prefix);

  return readItem(
    await getJson(
      queryUrl(
        world,
        "node",
        params,
      ),
    ),
    isNodeDetail,
  );
}

export async function fetchNodeAt(
  world: string,
  repo: string,
  file: string,
  line: number,
): Promise<NodeDetail> {
  const params = new URLSearchParams({ repo, file, line: String(line) });

  return readItem(
    await getJson(
      queryUrl(
        world,
        "node",
        params,
      ),
    ),
    isNodeDetail,
  );
}
