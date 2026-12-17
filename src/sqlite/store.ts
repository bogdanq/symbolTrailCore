/** Public backend facade for index.sqlite; SQL implementations stay inside this folder. */
export { SCHEMA_VERSION, readSchemaVersion } from "./schema";
export { readPublication, publishIndex } from "./publication";

export {
  indexDbRelative,
  indexDbPath,
  missingDbError,
  sanitizeWorldName,
  schemaMismatchError,
  assertWorldName,
} from "./db-path";

export type {
  RepoListRow,
  RepoMaps,
  RepoSourceSnapshot,
  RepoSnapshot,
  RepoWriteMeta,
  RepoWritePlan,
  StoredRepoState,
  SqlScope,
  StoredDecl,
  StoredFactHit,
} from "./types";

export { openIndex, openIndexRead, type IndexDb } from "./open";
export { hasVectorSearch } from "./vec";
export { invalidateSourceStamps } from "./write/invalidate.ts";
export { removeUnselectedRepos } from "./write/repos.ts";
export { withRepoWriteBatch } from "./write/batch.ts";

export {
  contentHashOf,
  fileStampOf,
  headShaOf,
  updateHeadSha,
  scanContentChange,
  outEdgesChanged,
  planRepoWrite,
  writeChunkVectors,
  writeRepo,
} from "./write/repo";

export {
  countRepoRows,
  readBlameFiles,
  readOutgoingEdges,
  readStoredRepoState,
  readResolutionDependencies,
  readWorldResolutionDependencies,
} from "./read/state";

export { readFactsMap } from "./read/snapshot";
export { readWriteSites } from "./read/write-sites.ts";
export { readParsedFiles } from "./read/parse.ts";
export { encodeParsedFile, type EncodedParsedFile } from "./parse-codec.ts";
export { listRepos, readRepo } from "./read/repo";

export { withImmediate, withReadTransaction } from "./tx";
export { withLibraryCatalogRead } from "./read/library-catalog";

export {
  sqlRelatedFacts,
  sqlBindingDeclarations,
  sqlFileDeclarations,
  sqlDeclarations,
  sqlNamedDeclarations,
  sqlNamedDeclarationCounts,
  sqlCallableDeclsBySymbols,
} from "./read/fact-batch";

export type { FactTarget, RelatedFacts } from "./types";
export { sqlTypeRelations, type TypeTarget } from "./read/type-batch";

export { sqlNamesBySymbols } from "./read/symbol-names";
export { sqlFactsByLibrary } from "./read/library-relations";

export {
  sqlFactsByCandidate,
  sqlCandidateUsageCounts,
} from "./read/candidate-relations";

export {
  sqlFactsByOrigin,
  sqlFactsByBinding,
  sqlFactsByInitializedBy,
  sqlFactsByOverrides,
  sqlFactsByName,
  sqlFactsByParent,
  sqlFactsOfFile,
  sqlDeclBySymbol,
  sqlNameBySymbol,
  sqlTypeMemberDecls,
  sqlTypePassThroughParents,
} from "./read/facts";

export {
  sqlShaPoints,
  sqlBlameShas,
  sqlBlameAtLine,
  sqlDeclLines,
  sqlDeclRangesOfFile,
  sqlCommit,
  sqlCommits,
} from "./read/git";

export type { DeclRange } from "./read/git";

export {
  sqlShasForIssue,
  sqlIssuePoints,
  sqlIssueById,
  sqlIssueForSha,
} from "./read/issues";

export { sqlUnusedDecls } from "./read/unused";
export { sqlAreaFacts, sqlAreaBlameCounts } from "./read/area";

export {
  readFileSkeleton,
  readLibs,
  readRepoMeta,
  readFileContentHash,
  sqlEdgesBySpecifierName,
  type SpecifierEdge,
} from "./read/files";

export {
  countVectorChunksInRepos,
  readVectorChunks,
  readSimilarChunks,
  type ChunkHit,
  type SimilarChunkQuery,
} from "./read/chunks";

export { readFactFiles, countStoredFiles } from "./read/stats";
export { sqlFactsOfRepo } from "./read/repo-facts";
