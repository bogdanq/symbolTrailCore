/** Query по FactsMap: search / graph / алиасы. */
export {
  graphQuery,
  hierarchyQuery,
  importCyclesQuery,
  resolveQuery,
  usesQuery,
  frameQuery,
} from "./graph/index.ts";
export { resolvePointsQuery, searchCallsQuery, searchQuery } from "./search/index.ts";
