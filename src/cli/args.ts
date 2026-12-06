import * as path from "path";
import { readJson } from "./io.ts";
import { indexCatalogPath, indexHome } from "../index-home.ts";
import {
  parseCatalog,
  resolveWorld,
  worldByRepoName,
  type DurableRoot,
  type IndexCatalog,
} from "../code-index/run/storage/index.ts";
import {
  snapshotName,
  type RootInput,
} from "../code-index/file-graph/repo/index.ts";

export type IndexRun = { world: string; roots: RootInput[] };

function resolvePath(raw: string): string {
  const trimmed = raw.trim();

  return path.isAbsolute(trimmed) ? trimmed : path.resolve(trimmed);
}

function splitRootsEnv(raw: string): string[] {
  return raw
    .split(path.delimiter)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function toRootInputs(roots: DurableRoot[]): RootInput[] {
  const base = path.dirname(indexHome());

  return roots.map((r) => {
    const input: RootInput = { path: path.resolve(base, r.path.trim()) };

    if (r.exclude !== undefined) input.exclude = r.exclude;

    if (r.name) input.name = r.name;

    if (r.alias) input.alias = r.alias;

    if (r.sourceRoot) input.sourceRoot = r.sourceRoot;

    if (r.exposes !== undefined) input.exposes = r.exposes;

    if (r.federationName) input.federationName = r.federationName;

    if (r.issue) input.issue = r.issue;

    return input;
  });
}

export function wantVectors(): boolean {
  return process.argv.includes("--vectors");
}

export function wantBlame(): boolean {
  return process.argv.includes("--blame");
}

function runFromPaths(
  paths: string[],
  catalog?: IndexCatalog | null,
): IndexRun {
  const first = paths[0];

  if (!first) throw new Error("filegraph: no root");

  const world = snapshotName({ path: first });

  const saved =
    catalog?.db.find((item) => item.root === world) ??
    catalog?.db.find((item) => item.root === catalog.active);

  const exclusions = new Map(
    toRootInputs(saved?.roots ?? []).map((root) => [root.path, root.exclude]),
  );

  const roots = paths.map((item, index) => {
    const input: RootInput = { path: item };
    const exclude = exclusions.get(item);

    if (exclude !== undefined) input.exclude = exclude;

    if (index === 0) input.name = world;

    return input;
  });

  return { world, roots };
}

function runFromCatalog(catalog: IndexCatalog): IndexRun {
  const setName = process.env.FILEGRAPH_SET?.trim();
  const name = setName || catalog.active;

  if (!name) throw new Error("index-roots: no active world");

  const world = resolveWorld(catalog, name);

  return { world: world.root, roots: toRootInputs(world.roots) };
}

function runFromFallback(): IndexRun {
  const raw = process.env.FILEGRAPH_ROOT?.trim() || ".";

  return runFromPaths([resolvePath(raw)]);
}

/** argv / `FILEGRAPH_ROOTS`, иначе `FILEGRAPH_REPO`, иначе `FILEGRAPH_SET`, иначе `active`. Нет каталога — `FILEGRAPH_ROOT` или рабочий каталог. */
export function collectRun(): IndexRun {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("-"));

  const catalog = parseCatalog(readJson(indexCatalogPath()));

  if (args.length >= 1)
    return runFromPaths(
      args.map((raw) => resolvePath(raw)),
      catalog,
    );

  const envRoots = process.env.FILEGRAPH_ROOTS?.trim();

  if (envRoots) {
    const parts = splitRootsEnv(envRoots);

    if (parts.length >= 1)
      return runFromPaths(
        parts.map((item) => resolvePath(item)),
        catalog,
      );
  }

  const repoName = process.env.FILEGRAPH_REPO?.trim();

  if (repoName) {
    if (!catalog) throw new Error(`index-roots: repo ${repoName} is missing`);

    const world = worldByRepoName(catalog, repoName);

    return { world: world.root, roots: toRootInputs(world.roots) };
  }

  if (catalog) return runFromCatalog(catalog);

  return runFromFallback();
}

/** Настройки процесса считываются при сборке CLI, до библиотечного вызова. */
export function cliIndexOptions(): { blame: boolean; vectors: boolean } {
  return { blame: wantBlame(), vectors: wantVectors() };
}
