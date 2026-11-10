/** Обход диска → вершины-файлы → рёбра import/reexport (`out`/`in`). Один проход на файл. */
import { getAllFiles } from "./get-all-files.ts";
import type { ExportDraft } from "../lang/javascript/parse-module.ts";
import type { LanguagePack } from "../lang/types.ts";
import { bindExportDrafts } from "./fill-exports.ts";
import type { RawImport } from "./types.ts";
import type { ParsedFile } from "../run/parse/parse-pool.ts";
import { parseFileSync, parseFilesSync } from "../run/parse/parse-pool.ts";
import { createFileMap, createRelativePath } from "./nodes";
import { createImportResolver } from "./resolve";
import { wireFileGraph } from "./wire";
import { bindParsedFiles } from "../run/parse/cache.ts";

export type BuildFileGraphOptions = {
  /** Уже разобранные файлы (пул). Нет id — читаем здесь. */
  parsed?: Map<string, ParsedFile>;
  onParse?: (done: number, total: number) => void;
};

export function buildFileGraph(
  projectRoot: string,
  language: LanguagePack,
  options?: BuildFileGraphOptions,
) {
  const extraResolve =
    language.extraResolve ?? ((_importerDir: string, _source: string) => []);

  const allFilePaths = getAllFiles(projectRoot, language.extensions);
  const nodes = createRelativePath(allFilePaths, projectRoot);
  const fileMap = createFileMap(nodes);
  const list = Object.values(fileMap);

  const parsed = options?.parsed
    ? new Map(options.parsed)
    : parseFilesSync(list, options?.onParse);

  if (options?.parsed) {
    let done = 0;

    for (const node of list) {
      if (parsed.has(node.id)) continue;

      parsed.set(node.id, parseFileSync(node.absPath, node.id));
      done += 1;
      options.onParse?.(done, list.length);
    }
  }

  const drafts = new Map<string, ExportDraft>();
  const importsByAbs = new Map<string, RawImport[]>();

  for (const node of list) {
    const row = parsed.get(node.id);

    if (!row) continue;

    drafts.set(node.id, row.draft);
    importsByAbs.set(node.absPath, row.imports);
  }

  bindExportDrafts(fileMap, drafts);
  bindParsedFiles(fileMap, parsed);

  const resolveImport = createImportResolver(
    fileMap,
    extraResolve,
    language.extensions,
    language.indexFiles,
    projectRoot,
  );

  wireFileGraph([
    {
      fileMap,
      extractImports: (absPath) => importsByAbs.get(absPath) ?? [],
      fillExports: (map, fileId, resolveFn) =>
        language.fillExports(
          map,
          fileId,
          resolveFn,
        ),
      resolve: (importerDir, source, importerFile) => {
        const id = resolveImport(
          importerDir,
          source,
          importerFile,
        );

        return id ? { id } : null;
      },
      resolveExports: resolveImport,
    },
  ]);

  return { fileMap, nodes, allFilePaths, resolveImport, parsed };
}
