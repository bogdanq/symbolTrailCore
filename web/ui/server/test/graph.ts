import type { IndexDb } from "../../../../src/sqlite/open.ts";
import type { GraphPage } from "../../src/api/graph/types.ts";
import { readGraphJson } from "../graph.ts";

export function readGraph(db: IndexDb, query: URLSearchParams): GraphPage {
  return JSON.parse(readGraphJson(db, query).toString("utf8")) as GraphPage;
}
