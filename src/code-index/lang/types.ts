import type {
  ExportSite,
  Node,
  RawImport,
  ResolveFn,
} from "../file-graph/types";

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
  ): Record<string, ExportSite>;
  extraResolve?(
    importerDir: string,
    source: string,
    importerFile?: string,
  ): string[];
};
