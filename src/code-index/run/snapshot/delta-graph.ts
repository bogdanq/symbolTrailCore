/** Связывание импортов и экспортов из сохранённого синтаксиса delta. */
import { createExportContext } from "../../file-graph/fill-exports.ts";
import { createImportResolver } from "../../file-graph/resolve.ts";
import { wireFileGraph } from "../../file-graph/wire.ts";
import type { Node, RawImport } from "../../file-graph/types.ts";
import type { createJavascriptPack, ExportDraft } from "../../lang/index.ts";
import type { ParsedFile } from "../parse/parse-pool.ts";
import type { FileGraphContext } from "../../file-graph/context.ts";

export function wireDeltaGraph(
  root: string,
  pack: ReturnType<typeof createJavascriptPack>,
  fileMap: Record<string, Node>,
  parsed: Map<string, ParsedFile>,
  context: FileGraphContext,
): void {
  const drafts = new Map<string, ExportDraft>();
  const importsByAbs = new Map<string, RawImport[]>();

  for (const [id, row] of parsed) {
    const node = fileMap[id];

    if (!node) continue;

    drafts.set(id, row.draft);
    importsByAbs.set(node.absPath, row.imports);
  }

  const exports = createExportContext(drafts);

  const extraResolve = pack.extraResolve ?? (() => []);

  const resolveImport = createImportResolver(
    fileMap,
    extraResolve,
    pack.extensions,
    pack.indexFiles,
    root,
  );

  wireFileGraph([
    {
      fileMap,
      context,
      extractImports: (absPath) => importsByAbs.get(absPath) ?? [],
      fillExports: (map, fileId, resolveFn) =>
        pack.fillExports(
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
}
