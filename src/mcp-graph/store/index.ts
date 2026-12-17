/** Публичный фасад чтения карт и SQL-индекса для MCP. */
export { repoHome } from "./context";
export { factsByLibrary } from "./library-relations";
export { factsByCandidate, candidateUsageCounts } from "./candidate-relations";

export type { DeclarationAddress } from "./addresses";

export {
  usesSql,
  factsOf,
  allFacts,
  areaFacts,
  factsByName,
  declsNamed,
  nameForSymbol,
  declFactBySymbol,
} from "./facts";

export {
  factsByParent,
  factsByOrigin,
  factsByBinding,
  factsByInitializedBy,
  factsByOverrides,
  prefetchRelations,
} from "./relations";

export {
  typeMemberDecls,
  typePassThroughParents,
  callableDeclsByTargets,
} from "./type-relations";

export { edgesBySpecifierName, type SpecifierEdge } from "./imports";

export {
  prefetchExportDeclarations,
  prefetchFileDeclarations,
} from "./export-prefetch";

export { exportDeclarationsOf } from "./export-declarations";

export {
  shaPoints,
  issuePoints,
  blameShas,
  areaBlameCounts,
  blameAtLine,
  declLines,
  declRangesOfFile,
  commitBySha,
  prefetchCommits,
  issueById,
  issueForSha,
} from "./history";

export { unusedCatalog } from "./unused";

export { withQueryRead } from "./read-context";

export { prefetchSymbolNames } from "./symbol-names";
export { prefetchDeclarationNames } from "./named-declarations";
export { prefetchTypeRelations, typePassThroughDecls } from "./type-relations";

export {
  prefetchDeclarations,
  prefetchBindingFiles,
  bindingDeclarationsOf,
} from "./hydration";
