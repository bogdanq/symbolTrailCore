import fs from "node:fs";
import path from "node:path";
import {
  indexDbRelative,
  missingDbError,
  schemaMismatchError,
} from "../../../src/sqlite/db-path.ts";
import { openIndexRead } from "../../../src/sqlite/open.ts";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import {
  readSchemaVersion,
  SCHEMA_VERSION,
} from "../../../src/sqlite/schema.ts";
import type { ApiError, Page } from "../src/api/common/types.ts";
import type { WorldCatalogRow } from "../src/api/worlds/types.ts";
import { parsePageQuery } from "./page.ts";
import type { PageQuery } from "./page.ts";
import {
  asInt,
  closeQuiet,
  errorCode,
  failureOf,
  ioError,
  repoRoot,
} from "./sql-util.ts";
import type { SqlInt } from "./sql-util.ts";

type Ok<T> = {
  ok: true;
  data: T;
};

type Err = {
  ok: false;
  error: ApiError;
};

const NAME_SORT = "name";

export function readCatalog(
  params: URLSearchParams,
): Ok<Page<WorldCatalogRow>> | Err {
  let names: string[];

  try {
    names = rootsOf(readRootsJson());
  }

  catch (err: unknown) {
    return { ok: false, error: ioError(err) };
  }

  return {
    ok: true,
    data: catalogPage(
      names,
      parsePageQuery(params),
      inspectWorld,
    ),
  };
}

export function readWorld(name: string): WorldCatalogRow | undefined {
  const names = rootsOf(readRootsJson());

  if (!names.includes(name)) {
    return undefined;
  }

  return inspectWorld(name);
}

export function catalogPage<T>(
  names: readonly string[],
  query: PageQuery,
  inspect: (name: string) => T,
): Page<T> {
  const ordered = orderedNames(names, query);
  const start = query.page * query.pageSize;
  const chosen = ordered.slice(start, start + query.pageSize);
  const items: T[] = [];

  for (const name of chosen) {
    items.push(inspect(name));
  }

  return {
    items,
    total: names.length,
    page: query.page,
    pageSize: query.pageSize,
  };
}

function orderedNames(names: readonly string[], query: PageQuery): string[] {
  const ordered = [...names];

  ordered.sort((left, right) => left.localeCompare(right));

  if (nameSort(query) && query.dir === "desc") {
    ordered.reverse();
  }

  return ordered;
}

function nameSort(query: PageQuery): boolean {
  return query.sort === null || query.sort === NAME_SORT;
}

function readRootsJson(): unknown {
  const filePath = path.join(
    repoRoot,
    ".SymbolTrail",
    "index-roots.json",
  );

  const text = fs.readFileSync(filePath, "utf8");

  return JSON.parse(text);
}

function rootsOf(value: unknown): string[] {
  if (!isRecord(value) || !("db" in value) || !Array.isArray(value.db)) {
    throw new Error("index-roots");
  }

  const names: string[] = [];
  const seen = new Set<string>();

  for (const item of value.db) {
    if (!isRecord(item) || !("root" in item)) {
      continue;
    }

    if (typeof item.root !== "string" || item.root === "") {
      continue;
    }

    if (seen.has(item.root)) {
      continue;
    }

    seen.add(item.root);
    names.push(item.root);
  }

  return names;
}

function isRecord(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inspectWorld(name: string): WorldCatalogRow {
  let dbPath = name;

  try {
    dbPath = path.resolve(repoRoot, indexDbRelative(name));
  }

  catch (err: unknown) {
    return worldError(
      name,
      dbPath,
      null,
      ioError(err),
    );
  }

  let bytes: number;

  try {
    const stat = fs.statSync(dbPath);

    if (!stat.isFile()) {
      return worldError(
        name,
        dbPath,
        null,
        {
          code: "missingDb",
          message: missingDbError(dbPath),
        },
      );
    }

    bytes = stat.size;
  }

  catch (err: unknown) {
    if (errorCode(err) === "ENOENT") {
      return worldError(
        name,
        dbPath,
        null,
        {
          code: "missingDb",
          message: missingDbError(dbPath),
        },
      );
    }

    return worldError(
      name,
      dbPath,
      null,
      ioError(err),
    );
  }

  let db: IndexDb | undefined;

  try {
    db = openIndexRead(dbPath);
    const version = readSchemaVersion(db);

    if (version !== SCHEMA_VERSION) {
      return worldError(
        name,
        dbPath,
        bytes,
        {
          code: "schemaMismatch",
          message: schemaMismatchError(dbPath),
        },
      );
    }

    const counts = catalogCounts(db);

    return {
      name,
      dbPath,
      bytes,
      at: latestAt(db),
      repoCount: counts.repoCount,
      fileCount: counts.fileCount,
      error: null,
    };
  }

  catch (err: unknown) {
    return worldError(
      name,
      dbPath,
      bytes,
      catalogFailure(err, dbPath),
    );
  }

  finally {
    closeQuiet(db);
  }
}

type CatalogCounts = {
  repoCount: number;
  fileCount: number;
};

export function catalogCounts(db: IndexDb): CatalogCounts {
  return {
    repoCount: countRows(db, "SELECT COUNT(*) AS n FROM repo"),
    fileCount: countRows(db, "SELECT COUNT(*) AS n FROM file"),
  };
}

function countRows(db: IndexDb, sql: string): number {
  const row = db.prepare<[], { n: SqlInt }>(sql).get();

  if (!row || row.n == null) {
    throw new Error("count");
  }

  return asInt(row.n);
}

function worldError(
  name: string,
  dbPath: string,
  bytes: number | null,
  error: ApiError,
): WorldCatalogRow {
  return {
    name,
    dbPath,
    bytes,
    at: null,
    repoCount: null,
    fileCount: null,
    error,
  };
}

function latestAt(db: IndexDb): string | null {
  const row = db
    .prepare<[], { at: string | null }>("SELECT MAX(at) AS at FROM repo")
    .get();

  if (!row || row.at == null) {
    return null;
  }

  return row.at;
}

function catalogFailure(err: unknown, dbPath: string): ApiError {
  const error = failureOf(err, dbPath);

  if (!("code" in error)) {
    return ioError(err);
  }

  return error;
}
