/** LanguagePack JS/TS: расширения, extractImports, fillExports. Диск и tsconfig не читает. */
import { fillExports } from "../../file-graph/fill-exports.ts";
import { extractImports } from "./extract-imports.ts";
import type { LanguagePack } from "../types";

export function assembleJavascriptPack(
  extraResolve: (
    importerDir: string,
    source: string,
    importerFile?: string,
  ) => string[],
): LanguagePack {
  return {
    id: "javascript",
    extensions: [".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"],
    indexFiles: ["index.js", "index.ts", "index.jsx", "index.tsx"],
    extractImports,
    fillExports,
    extraResolve,
  };
}
