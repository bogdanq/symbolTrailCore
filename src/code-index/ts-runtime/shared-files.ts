/** Неизменяемый снимок исходных байтов: одна общая область для всех TS-исполнителей. */
export type {
  SharedFileEntry,
  SharedSourcePlan,
  SharedMonolithicFiles,
  SharedFiles,
  SharedSourceCapture,
  SharedSourceReader,
  SharedSourceBlock,
  SharedFileReader,
} from "./shared-files/types.ts";

export { readSharedSource, createSharedFiles } from "./shared-files/capture.ts";

export {
  createSharedFileBlocks,
  sharedBuffers,
  sharedByteLength,
} from "./shared-files/blocks.ts";

export { subsetSharedFiles } from "./shared-files/subset.ts";
export { openSharedFiles } from "./shared-files/reader.ts";
export { openSharedFileSystem } from "./shared-files/file-system.ts";
