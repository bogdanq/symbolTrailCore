/** Дверь языка. Пак корня, один проход файла, факты. Грамматику снаружи не импортировать. */
import { aliasResolve } from "../file-graph/path-aliases.ts";
import { extractFacts } from "./javascript/facts/extract.ts";
import { collectImportBindings } from "./javascript/import-bindings.ts";
import { assembleJavascriptPack } from "./javascript/pack.ts";
import { emptyDraft, parseModule } from "./javascript/parse-module.ts";
import { parseFile } from "./javascript/parser.ts";
import type { LanguagePack } from "./types.ts";

export { parseFileSync, type ParsedFile } from "./parsed-file.ts";

export { PARSE_CACHE_VERSION } from "./parse-version.ts";

export type { LanguagePack } from "./types.ts";
export type { ExportDraft, ModuleParse } from "./javascript/parse-module.ts";

export {
  emptyDraft,
  parseModule,
  extractFacts,
  parseFile,
  collectImportBindings,
};

/** `aliasResolve` читает tsconfig. Пак получает готовый `extraResolve`. */
export function createJavascriptPack(projectRoot: string): LanguagePack {
  return assembleJavascriptPack(aliasResolve(projectRoot));
}
