import type {
  ExportSite,
  Node,
  RawImport,
  ResolveFn,
} from "../file-graph/types";
import type { ExportContext } from "../file-graph/fill-exports.ts";

/** Как язык подключается к `buildFileGraph`. */
export type LanguagePack = {
  id: string;
  extensions: string[];
  indexFiles: string[];
  extractImports(absPath: string): RawImport[];
  fillExports(
    fileMap: Record<string, Node>,
    fileId: string,
    resolve: ResolveFn,
    context?: ExportContext,
  ): Record<string, ExportSite>;
  extraResolve?(
    importerDir: string,
    source: string,
    importerFile?: string,
  ): string[];
};
