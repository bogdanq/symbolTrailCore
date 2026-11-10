export { buildFileGraph } from "./build.ts";
export type { BuildFileGraphOptions } from "./build.ts";
export {
  addImport,
  createImportedByEdges,
  mergeNameLine,
  mergeSpecifiers,
} from "./edges.ts";
export { createFileMap, createRelativePath, fileTag } from "./nodes.ts";
export { resolve } from "./resolve.ts";
export { wireFileGraph } from "./wire.ts";
export type { WireResolveFn, WireResolveHit, WireSnapshot } from "./wire.ts";

export type {
  EdgeKind,
  ExportSite,
  FileTag,
  InEdge,
  IndexRoot,
  Node,
  OutEdge,
  RawImport,
  RepoEdge,
  ResolveFn,
} from "./types.ts";
