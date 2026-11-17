export { buildFileGraph } from "./build.ts";
export { mergeNameLine } from "./edges/specifiers.ts";
export { createFileMap, createRelativePath, fileTag } from "./nodes.ts";
export { resolve } from "./resolve.ts";
export { wireFileGraph } from "./wire.ts";
export type { WireSnapshot } from "./wire.ts";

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

export type { FileGraphContext } from "./context.ts";
