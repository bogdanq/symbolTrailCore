/** Обход диска → вершины-файлы → рёбра import/reexport (`out`/`in`). Один проход на файл. */
import { getAllFiles } from "./get-all-files.ts";
import type { ExportDraft } from "../lang/javascript/parse-module.ts";
import type { LanguagePack } from "../lang/types.ts";
import { createExportContext } from "./fill-exports.ts";
import type { RawImport } from "./types.ts";
import type { ParsedFile, ParseSource } from "../lang/parsed-file.ts";
import { parseFileSync } from "../lang/parsed-file.ts";
import { parseFilesSync } from "./parse.ts";
import { createFileMap, createRelativePath } from "./nodes";
import { createImportResolver } from "./resolve";
import { wireFileGraph } from "./wire";
import type { FileGraphContext } from "./context.ts";
import { indexExclusions } from "./index-path.ts";

type BuildFileGraphOptions = {
  /** Уже разобранные файлы (пул). Нет id — читаем здесь. */
  parsed?: Map<string, ParsedFile>;
  readSource?: (absPath: string) => ParseSource | undefined;
  onParse?: (done: number, total: number) => void;
  exclude?: readonly string[];
};

export function buildFileGraph(
  projectRoot: string,
  language: LanguagePack,
  options?: BuildFileGraphOptions,
) {
  const extraResolve = language.extraResolve ?? (() => []);

  const allFilePaths = getAllFiles(
    projectRoot,
    language.extensions,
    { exclusions: indexExclusions(options?.exclude) },
  );

  const nodes = createRelativePath(allFilePaths, projectRoot);
  const fileMap = createFileMap(nodes);
  const list = Object.values(fileMap);

  const parsed = options?.parsed
    ? new Map(options.parsed)
    : parseFilesSync(
        list,
        options?.onParse,
        options?.readSource,
      );

  if (options?.parsed) {
    let done = 0;

    for (const node of list) {
      if (parsed.has(node.id)) continue;

      parsed.set(
        node.id,
        parseFileSync(
          node.absPath,
          node.id,
          options.readSource?.(node.absPath),
        ),
      );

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

  const exports = createExportContext(drafts);
  const context: FileGraphContext = { parsed };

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
      context,
      extractImports: (absPath) => importsByAbs.get(absPath) ?? [],
      fillExports: (map, fileId, resolveFn) =>
        language.fillExports(
          map,
          fileId,
          resolveFn,
          exports,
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

  return { fileMap, nodes, allFilePaths, resolveImport, parsed, context };
}
