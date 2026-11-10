/** Связывание импортов и экспортов всех снимков в общем файловом графе. */
import type { ExportDraft } from "../../lang/javascript/parse-module.ts";
import type { LanguagePack } from "../../lang/types.ts";
import type { Node, RawImport } from "../types.ts";
import { bindExportDrafts } from "../fill-exports.ts";
import type { ParsedFile } from "../../run/parse/parse-pool.ts";
import { wireFileGraph } from "../wire.ts";
import { memoizeResolve } from "../resolve.ts";
import { sourceModulesOf } from "./source-modules.ts";
import {
  resolveAcross,
  snapshotFiles,
  wrapExtraResolve,
} from "./cross-repo.ts";
import type { RootSnapshot } from "./repo-index.ts";

export function wireSnapshots(
  snapshots: RootSnapshot[],
  packs: LanguagePack[],
  parsedByName: Record<string, Map<string, ParsedFile>>,
): void {
  const files = snapshotFiles(snapshots);
  const modules = sourceModulesOf(snapshots);

  const inputs = snapshots.flatMap((snap, i) => {
    const pack = packs[i];

    if (!pack) return [];

    const parsed = parsedByName[snap.name] ?? new Map<string, ParsedFile>();
    const drafts = new Map<string, ExportDraft>();
    const importsByAbs = new Map<string, RawImport[]>();

    for (const node of Object.values(snap.fileMap)) {
      const row = parsed.get(node.id);

      if (!row) continue;

      drafts.set(node.id, row.draft);
      importsByAbs.set(node.absPath, row.imports);
    }

    bindExportDrafts(snap.fileMap, drafts);

    const extraResolve = wrapExtraResolve(
      pack,
      snapshots,
      modules,
    );

    const resolveHit = memoizeResolve((importerDir, source, importerFile) =>
      resolveAcross(
        { dir: importerDir, repo: snap.name, file: importerFile },
        source,
        snapshots,
        extraResolve,
        pack.extensions,
        pack.indexFiles,
        files,
      ),
    );

    return [
      {
        name: snap.name,
        fileMap: snap.fileMap,
        extractImports: (absPath: string) => importsByAbs.get(absPath) ?? [],
        fillExports: (
          map: Record<string, Node>,
          fileId: string,
          resolveFn: (
            importerDir: string,
            source: string,
            importerFile?: string,
          ) => string | null,
        ) =>
          pack.fillExports(
            map,
            fileId,
            resolveFn,
          ),
        resolve: (
          importerDir: string,
          source: string,
          importerFile?: string,
        ) => {
          const resolved = resolveHit(
            importerDir,
            source,
            importerFile,
          );

          if (!resolved) return null;

          return {
            id: resolved.id,
            ...(resolved.repo !== snap.name ? { repo: resolved.repo } : {}),
          };
        },
        resolveExports: (
          importerDir: string,
          source: string,
          importerFile?: string,
        ) => {
          const resolved = resolveHit(
            importerDir,
            source,
            importerFile,
          );

          if (!resolved || resolved.repo !== snap.name) return null;

          return resolved.id;
        },
      },
    ];
  });

  wireFileGraph(inputs);
}
