/** Связывание импортов и экспортов из сохранённого синтаксиса delta. */
import { bindExportDrafts } from "../../file-graph/fill-exports.ts";
import { createImportResolver } from "../../file-graph/resolve.ts";
import { wireFileGraph } from "../../file-graph/wire.ts";
import type { Node, RawImport } from "../../file-graph/types.ts";
import type { createJavascriptPack, ExportDraft } from "../../lang/index.ts";
import type { ParsedFile } from "../parse/parse-pool.ts";

export function wireDeltaGraph(
  root: string,
  pack: ReturnType<typeof createJavascriptPack>,
  fileMap: Record<string, Node>,
  parsed: Map<string, ParsedFile>,
): void {
  const drafts = new Map<string, ExportDraft>();
  const importsByAbs = new Map<string, RawImport[]>();

  for (const [id, row] of parsed) {
    const node = fileMap[id];

    if (!node) continue;

    drafts.set(id, row.draft);
    importsByAbs.set(node.absPath, row.imports);
  }

  bindExportDrafts(fileMap, drafts);

  const extraResolve =
    pack.extraResolve ?? ((_dir: string, _source: string) => []);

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
      extractImports: (absPath) => importsByAbs.get(absPath) ?? [],
      fillExports: (map, fileId, resolveFn) =>
        pack.fillExports(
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
}
