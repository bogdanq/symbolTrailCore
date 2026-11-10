/** Резолв импорта в соседний снимок и кросс-репо рёбра. Тип RootSnapshot живёт в repo-index.ts. */
import * as path from "path";
import { existingModule } from "../existing-module.ts";
import { memoizeResolve } from "../resolve.ts";
import type { LanguagePack } from "../../lang/types.ts";
import type { RawImport, RepoEdge } from "../types.ts";
import { addImport, createImportedByEdges, EdgeIndexes } from "../edges.ts";
import { exportKey } from "./pkg-exports.ts";
import {
  sourceCandidates,
  sourceModulesOf,
  type SourceModule,
} from "./source-modules.ts";
import type { RootSnapshot } from "./repo-index.ts";
import { bindResolvedImports, type ResolvedImport } from "../import-targets.ts";

export type ResolvedFile = { id: string; repo: string };

type PrefixTarget = {
  snapshot: RootSnapshot;
  prefix: string;
  order: number;
  isPackage: boolean;
};

function isInside(abs: string, root: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(abs));

  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * Кандидаты для `source`, если он начинается с `prefix` (`pkg` пакета или имя снимка).
 * null — префикс не подошёл. Точные exposes/exports предшествуют корню исходников.
 */
function resolveByPrefix(
  prefix: string,
  source: string,
  module: SourceModule,
  useExports = true,
): string[] | null {
  const key = exportKey(prefix, source);

  if (!key) return null;

  return sourceCandidates(
    module,
    key,
    useExports,
  );
}

/** Явный alias приоритетен; без него — правила языка и `pkg` / имя снимка. */
export function wrapExtraResolve(
  pack: LanguagePack,
  snapshots: RootSnapshot[],
  modules = sourceModulesOf(snapshots),
): (importerDir: string, source: string, importerFile?: string) => string[] {
  const base =
    pack.extraResolve ?? ((_importerDir: string, _source: string) => []);

  const byPrefix = new Map<string, PrefixTarget[]>();
  const explicitByPrefix = new Map<string, RootSnapshot>();

  for (const [order, snapshot] of snapshots.entries()) {
    if (snapshot.alias) {
      explicitByPrefix.set(snapshot.alias, snapshot);

      continue;
    }

    const prefixes = snapshot.pkg ? [snapshot.pkg] : [];
    const federation = modules.get(snapshot.name)?.federation;

    if (federation && !prefixes.includes(federation.name))
      prefixes.push(federation.name);

    if (snapshot.name !== snapshot.pkg) prefixes.push(snapshot.name);

    for (const prefix of prefixes) {
      const targets = byPrefix.get(prefix) ?? [];

      targets.push({
        snapshot,
        prefix,
        order,
        isPackage: prefix === snapshot.pkg,
      });

      byPrefix.set(prefix, targets);
    }
  }

  return (importerDir, source, importerFile) => {
    const fromPack = base(
      importerDir,
      source,
      importerFile,
    );

    for (
      let end = source.length;
      end >= 0;
      end = source.lastIndexOf("/", end - 1)
    ) {
      const prefix = source.slice(0, end);
      const explicit = explicitByPrefix.get(prefix);

      const module = explicit ? modules.get(explicit.name) : undefined;

      if (explicit && module) {
        return [
          ...fromPack,
          ...(resolveByPrefix(
            prefix,
            source,
            module,
          ) ?? []),
        ];
      }

      if (end === 0) break;
    }

    const fromPkg: string[] = [];
    const matches: PrefixTarget[] = [];
    const seen = new Set<RootSnapshot>();

    for (
      let end = source.length;
      end >= 0;
      end = source.lastIndexOf("/", end - 1)
    ) {
      matches.push(...(byPrefix.get(source.slice(0, end)) ?? []));

      if (end === 0) break;
    }

    matches.sort(
      (a, b) => a.order - b.order || Number(b.isPackage) - Number(a.isPackage),
    );

    for (const match of matches) {
      if (seen.has(match.snapshot)) continue;

      seen.add(match.snapshot);
      const module = modules.get(match.snapshot.name);

      if (!module) continue;

      const candidates = resolveByPrefix(
        match.prefix,
        source,
        module,
        match.isPackage,
      );

      if (candidates) fromPkg.push(...candidates);
    }

    return [...fromPack, ...fromPkg];
  };
}

function findResolved(
  abs: string,
  snapshots: RootSnapshot[],
): ResolvedFile | null {
  let hit: ResolvedFile | null = null;
  let rootLength = -1;

  for (const snap of snapshots) {
    if (!isInside(abs, snap.path)) continue;

    const id = path.relative(snap.path, abs).split(path.sep).join("/");
    const node = snap.fileMap[id];
    const length = path.resolve(snap.path).length;

    // Явно выбранный вложенный корень имеет приоритет перед охватывающим его родителем.
    if (node?.absPath !== abs || length <= rootLength) continue;

    hit = { id: node.id, repo: snap.name };
    rootLength = length;
  }

  return hit;
}

/** Абсолютный путь → снимок; вложенный корень побеждает охватывающий. */
export function snapshotFiles(
  snapshots: RootSnapshot[],
): Map<string, ResolvedFile> {
  const files = new Map<string, ResolvedFile>();
  const rootLengths = new Map<string, number>();

  for (const snap of snapshots) {
    const length = path.resolve(snap.path).length;

    for (const node of Object.values(snap.fileMap)) {
      if (!isInside(node.absPath, snap.path)) continue;

      const id = path
        .relative(snap.path, node.absPath)
        .split(path.sep)
        .join("/");

      const target = snap.fileMap[id];

      if (target?.absPath !== node.absPath) continue;

      if (length <= (rootLengths.get(node.absPath) ?? -1)) continue;

      files.set(node.absPath, { id: target.id, repo: snap.name });
      rootLengths.set(node.absPath, length);
    }
  }

  return files;
}

export function resolveAcross(
  importer: { dir: string; repo: string; file?: string },
  source: string,
  snapshots: RootSnapshot[],
  extraResolve: (
    importerDir: string,
    source: string,
    importerFile?: string,
  ) => string[],
  extensions: string[],
  indexFiles: string[],
  files?: ReadonlyMap<string, ResolvedFile>,
): ResolvedFile | null {
  const isRelative = source.startsWith(".") || source.startsWith("/");

  const candidates = isRelative
    ? [path.resolve(importer.dir, source)]
    : extraResolve(
        importer.dir,
        source,
        importer.file,
      );

  for (const base of candidates) {
    const abs = existingModule(
      base,
      extensions,
      indexFiles,
    );

    if (!abs) continue;

    const hit = files ? files.get(abs) : findResolved(abs, snapshots);

    if (hit) return hit;
  }

  return null;
}

export function foldRepoOut(snap: RootSnapshot): RepoEdge[] | undefined {
  const buckets = new Map<string, RepoEdge>();

  for (const node of Object.values(snap.fileMap)) {
    for (const edge of node.out) {
      if (!edge.repo || edge.repo === snap.name) continue;

      const key = `${edge.repo}\0${edge.kind}`;
      const existing = buckets.get(key);

      if (existing) existing.n += 1;

      else buckets.set(key, { to: edge.repo, kind: edge.kind, n: 1 });
    }
  }

  if (buckets.size === 0) return undefined;

  return [...buckets.values()];
}

/** Рёбра, чей resolve попал в другой снимок. Локальные `out` уже стоят. */
export function addCrossRepoEdges(
  snapshots: RootSnapshot[],
  packs: LanguagePack[],
  importsByRepo: Record<string, Record<string, RawImport[]>>,
): void {
  const byName = new Map<string, RootSnapshot>();
  const indexes = new EdgeIndexes();
  const files = snapshotFiles(snapshots);
  const modules = sourceModulesOf(snapshots);

  for (const snapshot of snapshots) {
    if (!byName.has(snapshot.name)) byName.set(snapshot.name, snapshot);
  }

  snapshots.forEach((snap, i) => {
    const pack = packs[i];

    if (!pack) return;

    const extraResolve = wrapExtraResolve(
      pack,
      snapshots,
      modules,
    );

    const resolveImport = memoizeResolve((importerDir, source, importerFile) =>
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

    const imports = importsByRepo[snap.name] ?? {};
    const targets = new Map<string, Map<string, ResolvedImport | null>>();
    bindResolvedImports(snap.fileMap, targets);

    for (const node of Object.values(snap.fileMap)) {
      const raws = imports[node.id] ?? [];
      const importerDir = path.dirname(node.absPath);
      const sources = new Map<string, ResolvedImport | null>();
      targets.set(node.id, sources);

      for (const raw of raws) {
        const resolved = resolveImport(
          importerDir,
          raw.source,
          node.absPath,
        );

        sources.set(
          raw.source,
          resolved
            ? {
                to: resolved.id,
                ...(resolved.repo !== snap.name ? { repo: resolved.repo } : {}),
              }
            : null,
        );

        if (!resolved || resolved.repo === snap.name) continue;

        addImport(
          node,
          resolved.id,
          raw.kind,
          raw.specifiers,
          raw.line,
          raw.nameLine,
          resolved.repo,
          indexes,
          raw.sideEffect,
          raw.importRange,
        );

        const target = byName.get(resolved.repo)?.fileMap[resolved.id];

        if (!target) continue;

        createImportedByEdges(
          target,
          node.id,
          raw.kind,
          raw.specifiers,
          raw.line,
          raw.nameLine,
          snap.name,
          indexes,
          raw.sideEffect,
          raw.importRange,
        );
      }
    }
  });
}
