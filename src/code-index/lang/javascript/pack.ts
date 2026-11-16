/** LanguagePack JS/TS: расширения, extractImports, fillExports. Диск и tsconfig не читает. */
import { fillExports } from "../../file-graph/fill-exports.ts";
import { extractImports } from "./extract-imports.ts";
import type { LanguagePack } from "../types";
import {
  JAVASCRIPT_EXTENSIONS,
  JAVASCRIPT_INDEX_FILES,
} from "./module-paths.ts";

export function assembleJavascriptPack(
  extraResolve: (
    importerDir: string,
    source: string,
    importerFile?: string,
  ) => string[],
): LanguagePack {
  return {
    id: "javascript",
    extensions: [...JAVASCRIPT_EXTENSIONS],
    indexFiles: [...JAVASCRIPT_INDEX_FILES],
    extractImports,
    fillExports,
    extraResolve,
  };
}
