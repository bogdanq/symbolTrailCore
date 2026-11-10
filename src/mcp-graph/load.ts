/** Чтение базы активного индекса для MCP. Live — SQL-срез; тесты — graphFromMaps. */
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import type { FactsMap, LibCard } from "../code-index/fact-graph/index";
import type { ChunkMap } from "../code-index/chunk";
import type { GitMap, IssueMap } from "../code-index/git";
import type { IndexRoot } from "../code-index/file-graph/types";
import {
  INDEX_ROOTS_FILE,
  parseCatalog,
  resolveWorld,
  type IndexCatalog,
} from "../code-index/run/storage/index.ts";
import {
  indexDbRelative,
  listRepos,
  missingDbError,
  openIndexRead,
  readSchemaVersion,
  readPublication,
  schemaMismatchError,
  SCHEMA_VERSION,
  type IndexDb,
} from "../sqlite/store";
import { readFileSkeleton, readLibs, readRepoMeta } from "../sqlite/store";
import type {
  FileMap,
  GraphData,
  IndexMeta,
  LoadedIndex,
  QuerySource,
} from "./types";

const ROOT = path.resolve(
  // @ts-ignore
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

let cached: {
  file: string;
  identity: string;
  mtime: number;
  db: IndexDb;
  index: LoadedIndex;
} | null = null;

const NO_WORLD_ERROR =
  "Нет активного индекса в .SymbolTrail/index-roots.json — соберите граф";

function missingFile(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: unknown }).code === "ENOENT"
  );
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

/** `FILEGRAPH_SET` или `active`. Нет каталога и нет `FILEGRAPH_SET` — ошибка, не чужая база. */
function catalogDbPath(): string | { error: string } {
  const file = path.join(ROOT, INDEX_ROOTS_FILE);
  let raw: unknown;

  try {
    raw = JSON.parse(fs.readFileSync(file, "utf-8")) as unknown;
  }

  catch (err) {
    if (!missingFile(err)) return { error: errorText(err, "index-roots") };

    raw = null;
  }

  let catalog: IndexCatalog | null;

  try {
    catalog = parseCatalog(raw);
  }

  catch (err) {
    return { error: errorText(err, "index-roots") };
  }

  const setName = process.env.FILEGRAPH_SET?.trim();

  if (!catalog) {
    if (!setName) return { error: NO_WORLD_ERROR };

    try {
      return path.join(ROOT, indexDbRelative(setName));
    }

    catch (err) {
      return { error: errorText(err, "index db") };
    }
  }

  const name = setName || catalog.active;

  if (!name) return { error: NO_WORLD_ERROR };

  try {
    const world = resolveWorld(catalog, name);

    return path.join(ROOT, indexDbRelative(world.root));
  }

  catch (err) {
    return { error: errorText(err, "index-roots") };
  }
}

function dbMtime(file: string): number {
  const main = fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0;
  const wal = `${file}-wal`;
  const walMtime = fs.existsSync(wal) ? fs.statSync(wal).mtimeMs : 0;

  return Math.max(main, walMtime);
}

function closeCached(): void {
  if (!cached) return;

  try {
    cached.db.close();
  }

  catch {
    /* already closed */
  }

  cached = null;
}

/** Карты → GraphData. Maps только в памяти, на диск не писать. */
export function graphFromMaps(
  fileMap: FileMap,
  factsMap: FactsMap,
  meta: IndexMeta = { root: "" },
  extra?: {
    gitMap?: GitMap;
    issueMap?: IssueMap;
    chunkMap?: ChunkMap;
    dirtyFiles?: string[];
    repo?: string;
    libs?: LibCard[];
  },
): GraphData {
  const graph: GraphData = {
    fileMap,
    factsMap,
    meta,
  };

  if (extra?.gitMap) graph.gitMap = extra.gitMap;

  if (extra?.issueMap) graph.issueMap = extra.issueMap;

  if (extra?.chunkMap) graph.chunkMap = extra.chunkMap;

  if (extra?.dirtyFiles?.length) graph.dirtyFiles = extra.dirtyFiles;

  if (extra?.repo) graph.repo = extra.repo;

  if (extra?.libs?.length) graph.libs = extra.libs;

  return graph;
}

export function indexFromMaps(
  graphs: GraphData[],
  meta: IndexMeta,
): LoadedIndex {
  return { meta, graphs };
}

export function isLoadedIndex(src: QuerySource): src is LoadedIndex {
  return Array.isArray((src as LoadedIndex).graphs);
}

export function asIndex(src: QuerySource): LoadedIndex {
  if (isLoadedIndex(src)) return src;

  return { meta: src.meta, graphs: [src] };
}

function matchesRepo(graph: GraphData, repo: string): boolean {
  if (graph.repo === repo) return true;

  return graph.repo == null && graph.sql?.repo === repo;
}

/** Search/resolve q: без `repo` — все снимки; с токеном — только этот. Один снимок имя на graph не пишет, токен совпадает с sql.repo. */
export function graphsForRepo(index: LoadedIndex, repo?: string): GraphData[] {
  if (!repo) return index.graphs;

  return index.graphs.filter((g) => matchesRepo(g, repo));
}

function toIndexRoot(row: {
  name: string;
  root: string;
  pkg?: string;
  out?: IndexRoot["out"];
}): IndexRoot {
  const root: IndexRoot = { name: row.name, path: row.root };

  if (row.pkg) root.pkg = row.pkg;

  if (row.out?.length) root.out = row.out;

  return root;
}

function graphFromSql(
  db: IndexDb,
  repoName: string,
  stampRepo: boolean,
): GraphData | undefined {
  const metaRow = readRepoMeta(db, repoName);

  if (!metaRow) return undefined;

  const fileMap = readFileSkeleton(db, repoName);
  const libs = readLibs(db, repoName);

  const graph: GraphData = {
    fileMap,
    factsMap: {},
    meta: { root: metaRow.root, at: metaRow.at },
    sql: { db, repo: repoName },
  };

  if (libs.length) graph.libs = libs;

  if (stampRepo) graph.repo = repoName;

  return graph;
}

/**
 * Live MCP: открывает readonly базу `FILEGRAPH_SET` или `active`.
 * Факты / git / chunks — SQL-срезы по индексам, не полный `readRepo`.
 * Публикация определяет версию; mtime/identity помогают заметить замену файла.
 * Readonly handle держится открытым, транзакцией запроса управляет dispatch.
 */
export function loadIndex(): LoadedIndex | { error: string } {
  const picked = catalogDbPath();

  if (typeof picked !== "string") return picked;

  const dbPath = picked;

  if (!fs.existsSync(dbPath)) return { error: missingDbError(dbPath) };

  const mtime = dbMtime(dbPath);
  const stat = fs.statSync(dbPath);
  const identity = `${stat.dev}:${stat.ino}:${stat.ctimeMs}`;

  if (
    cached &&
    cached.file === dbPath &&
    cached.identity === identity &&
    cached.mtime === mtime &&
    readPublication(cached.db) === cached.index.meta.version
  ) {
    return cached.index;
  }

  closeCached();
  let db: IndexDb;

  try {
    db = openIndexRead(dbPath);
  }

  catch {
    return { error: missingDbError(dbPath) };
  }

  try {
    if (readSchemaVersion(db) !== SCHEMA_VERSION) {
      db.close();

      return { error: schemaMismatchError(dbPath) };
    }

    const version = readPublication(db);
    const repos = listRepos(db);

    if (repos.length === 0) {
      db.close();

      return { error: missingDbError(dbPath) };
    }

    const stampRepo = repos.length >= 2;
    const graphs: GraphData[] = [];

    for (const repo of repos) {
      const g = graphFromSql(
        db,
        repo.name,
        stampRepo,
      );

      if (!g) {
        db.close();

        return { error: missingDbError(dbPath) };
      }

      graphs.push(g);
    }

    const meta: IndexMeta = {
      root: path.dirname(dbPath),
      world: path.basename(path.dirname(dbPath)),
      ...(version ? { version } : {}),
      roots: repos.map(toIndexRoot),
    };

    const index = indexFromMaps(graphs, meta);

    for (const graph of graphs) {
      graph.meta.version = version;
      graph.meta.world = meta.world;
    }

    index.dbPath = dbPath;
    index.db = db;
    cached = { file: dbPath, identity, mtime, db, index };

    return index;
  }

  catch (err) {
    try {
      db.close();
    }

    catch {
      /* ignore */
    }

    throw err;
  }
}
