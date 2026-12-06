import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { promisify } from "node:util";
import { constants, gzip } from "node:zlib";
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
import type { ChainRow } from "../src/api/chain/types.ts";
import type { ApiError, Page, CursorPage } from "../src/api/common/types.ts";
import type { FileExport, ExportRef } from "../src/api/exports/types.ts";
import type {
  FileEdgeRow,
  FileEdgeName,
  FileNameRow,
  FileHead,
  FileSlice,
  FileTableRow,
} from "../src/api/files/types.ts";
import type { HeatRow } from "../src/api/heat/types.ts";
import type { RepoSlice, RepoTableRow } from "../src/api/repos/types.ts";
import type { SourceSlice } from "../src/api/source/types.ts";
import type { SymbolPlacesPage } from "../src/api/symbols/types.ts";
import { readCatalog, readWorld } from "./catalog.ts";
import { readChain, readDeclHead, readDeclPage } from "./chain.ts";
import { readFileEdgeNames, EdgeNamesRequestError } from "./file-edge-names.ts";
import { readFileEdges } from "./file-edges.ts";
import { readFileNames } from "./file-names.ts";
import { readFileExports, readExportRefs } from "./file-exports.ts";
import { readFileRow, readFileTable, readFiles } from "./files.ts";
import { readHeat } from "./heat.ts";
import { parsePageQuery } from "./page.ts";
import { readRepoRow, readRepoTable, readRepos } from "./repos.ts";
import { searchMiddleware } from "./search.ts";
import { readSource } from "./source.ts";
import {
  closeQuiet,
  failureOf,
  ioError,
  repoRoot,
  SliceNotFound,
} from "./sql-util.ts";
import type { NotFound } from "./sql-util.ts";
import { readPlaces } from "./symbol-places.ts";
import { readWorldSummary, readWorldCounts } from "./world-summary.ts";
import { readGraphJson, GraphRequestError } from "./graph.ts";
import { readNode, readNodeAt, NodeRequestError } from "./node.ts";
import type { NodeDetail } from "../src/api/graph/types.ts";
import type { WorldSummary, RepoCount } from "../src/api/worlds/types.ts";
import { readCommits, readCommitIssues } from "./symbol-commits.ts";
import { readSimilar } from "./symbol-similar.ts";
import type { SimilarPage } from "../src/api/symbols/types.ts";
import type { SymbolCommit } from "../src/api/symbols/types.ts";

/** Dev-срезы index.sqlite. Браузер этот модуль не импортирует. */

const JSON_TYPE = "application/json; charset=utf-8";
const GRAPH_GZIP_MIN = 64 * 1024;
const compressGraph = promisify(gzip);
const compressedGraphs = new WeakMap<Buffer, Promise<Buffer>>();

type SliceKind =
  | "graph"
  | "node"
  | "world-summary"
  | "world-counts"
  | "symbol-similar"
  | "symbol-commits"
  | "commit-issues"
  | "file-exports"
  | "export-refs"
  | "file-names"
  | "file-edge-names"
  | "file-edges"
  | "repos"
  | "files"
  | "chain"
  | "decls"
  | "heat"
  | "source"
  | "symbol-places"
  | "repo"
  | "file"
  | "decl";

type SliceData =
  | Buffer
  | NodeDetail
  | WorldSummary
  | Page<RepoCount>
  | SimilarPage
  | Page<SymbolCommit>
  | CursorPage<string>
  | Page<FileExport>
  | Page<ExportRef>
  | Page<FileNameRow>
  | RepoSlice[]
  | Page<RepoTableRow>
  | CursorPage<FileEdgeName>
  | Page<FileEdgeRow>
  | FileSlice[]
  | Page<FileTableRow>
  | ChainRow[]
  | Page<ChainRow>
  | HeatRow[]
  | SourceSlice
  | SymbolPlacesPage
  | RepoSlice
  | FileHead
  | ChainRow;

type Ok<T> = {
  ok: true;
  data: T;
};

type Err = {
  ok: false;
  error: ApiError | NotFound;
};

type Route = {
  world: string;
  kind: SliceKind;
  query: URLSearchParams;
};

export function slicesMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: (err?: unknown) => void,
): void {
  if (searchMiddleware(req, res)) {
    return;
  }

  const url = req.url ?? "";

  if (!isSliceUrl(url)) {
    next();

    return;
  }

  void serve(req, res).catch((err: unknown) => {
    const badRequest =
      err instanceof EdgeNamesRequestError ||
      err instanceof GraphRequestError ||
      err instanceof NodeRequestError;

    sendJson(
      res,
      badRequest ? 400 : 500,
      badRequest ? { message: err.message } : ioError(err),
    );
  });
}

async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== "GET") {
    sendJson(
      res,
      404,
      { message: "не найдено" },
    );

    return;
  }

  const pathname = pathnameOf(req.url ?? "");

  if (pathname === "/api/worlds") {
    const catalog = readCatalog(searchParamsOf(req.url ?? ""));

    if (!catalog.ok) {
      sendJson(
        res,
        statusFor(catalog.error),
        catalog.error,
      );

      return;
    }

    sendJson(
      res,
      200,
      catalog.data,
    );

    return;
  }

  const worldName = worldNameOf(pathname);

  if (worldName !== undefined) {
    const row = readWorld(worldName);

    if (!row) {
      sendJson(
        res,
        404,
        { message: "не найдено" },
      );

      return;
    }

    sendJson(
      res,
      200,
      row,
    );

    return;
  }

  const route = routeOf(req.url ?? "");

  if (!route) {
    sendJson(
      res,
      404,
      { message: "не найдено" },
    );

    return;
  }

  const result = run(route.world, (db) => {
    return readSlice(
      db,
      route.kind,
      route.query,
      route.world,
    );
  });

  if (!result.ok) {
    sendJson(
      res,
      statusFor(result.error),
      result.error,
    );

    return;
  }

  if (route.kind === "graph") {
    await sendGraph(
      req,
      res,
      result.data,
    );

    return;
  }

  sendJson(
    res,
    200,
    result.data,
  );
}

function routeOf(raw: string): Route | undefined {
  let url: URL;

  try {
    url = new URL(raw, "http://127.0.0.1");
  }

  catch {
    return undefined;
  }

  const parts = url.pathname.split("/");

  if (parts.length !== 5 || parts[1] !== "api" || parts[2] !== "w") {
    return undefined;
  }

  const world = parts[3];
  const kind = parts[4];

  if (!world || !kind || !isKind(kind)) {
    return undefined;
  }

  return { world, kind, query: url.searchParams };
}

function worldNameOf(pathname: string): string | undefined {
  const parts = pathname.split("/");

  if (parts.length !== 4 || parts[1] !== "api" || parts[2] !== "worlds") {
    return undefined;
  }

  const raw = parts[3];

  if (raw === undefined || raw === "") {
    return undefined;
  }

  try {
    return decodeURIComponent(raw);
  }

  catch {
    return undefined;
  }
}

function isSliceUrl(raw: string): boolean {
  const pathname = pathnameOf(raw);

  return (
    pathname === "/api/worlds" ||
    pathname.startsWith("/api/worlds/") ||
    pathname.startsWith("/api/w/")
  );
}

function pathnameOf(raw: string): string {
  try {
    return new URL(raw, "http://127.0.0.1").pathname;
  }

  catch {
    return "";
  }
}

function searchParamsOf(raw: string): URLSearchParams {
  try {
    return new URL(raw, "http://127.0.0.1").searchParams;
  }

  catch {
    return new URLSearchParams();
  }
}

function isKind(kind: string): kind is SliceKind {
  return (
    kind === "graph" ||
    kind === "node" ||
    kind === "world-summary" ||
    kind === "world-counts" ||
    kind === "symbol-similar" ||
    kind === "symbol-commits" ||
    kind === "commit-issues" ||
    kind === "file-exports" ||
    kind === "export-refs" ||
    kind === "file-names" ||
    kind === "file-edge-names" ||
    kind === "file-edges" ||
    kind === "repos" ||
    kind === "files" ||
    kind === "chain" ||
    kind === "decls" ||
    kind === "heat" ||
    kind === "source" ||
    kind === "symbol-places" ||
    kind === "repo" ||
    kind === "file" ||
    kind === "decl"
  );
}

function run<T>(world: string, read: (db: IndexDb) => T): Ok<T> | Err {
  let dbPath: string;

  try {
    dbPath = path.resolve(repoRoot, indexDbRelative(world));
  }

  catch {
    return { ok: false, error: { message: "не найдено" } };
  }

  if (!fs.existsSync(dbPath)) {
    return {
      ok: false,
      error: { code: "missingDb", message: missingDbError(dbPath) },
    };
  }

  let db: IndexDb | undefined;

  try {
    db = openIndexRead(dbPath);
    const version = readSchemaVersion(db);

    if (version !== SCHEMA_VERSION) {
      return {
        ok: false,
        error: {
          code: "schemaMismatch",
          message: schemaMismatchError(dbPath),
        },
      };
    }

    return { ok: true, data: read(db) };
  }

  catch (err: unknown) {
    if (
      err instanceof EdgeNamesRequestError ||
      err instanceof GraphRequestError ||
      err instanceof NodeRequestError
    )
      throw err;

    return { ok: false, error: failureOf(err, dbPath) };
  }

  finally {
    closeQuiet(db);
  }
}

function readSlice(
  db: IndexDb,
  kind: SliceKind,
  query: URLSearchParams,
  world: string,
): SliceData {
  if (kind === "graph") return readGraphJson(db, query);

  if (kind === "node" && !query.has("id") && query.has("file")) {
    return readNodeAt(
      db,
      query.get("repo") ?? "",
      query.get("file") ?? "",
      Number(query.get("line")),
    );
  }

  if (kind === "node")
    return readNode(
      db,
      query.get("repo") ?? "",
      query.get("id") ?? "",
      query.get("prefix") ?? "",
    );

  if (kind === "world-summary") {
    return readWorldSummary(
      db,
      query.get("kind") ?? "files",
      query.get("test") === "0",
    );
  }

  if (kind === "world-counts") {
    return readWorldCounts(
      db,
      query.get("kind") ?? "files",
      query.get("test") === "0",
      parsePageQuery(query),
    );
  }

  if (kind === "symbol-similar") {
    return readSimilar(
      db,
      query.get("repo") ?? "",
      query.get("file") ?? "",
      query.get("symbol") ?? "",
      parsePageQuery(query),
    );
  }

  if (kind === "symbol-commits") {
    return readCommits(
      db,
      query.get("repo") ?? "",
      query.get("file") ?? "",
      query.get("symbol") ?? "",
      parsePageQuery(query),
    );
  }

  if (kind === "commit-issues") {
    return readCommitIssues(
      db,
      query.get("repo") ?? "",
      query.get("sha") ?? "",
      parsePageQuery(query),
    );
  }

  if (kind === "file-exports") {
    return readFileExports(
      db,
      query.get("repo") ?? "",
      query.get("file") ?? "",
      parsePageQuery(query),
    );
  }

  if (kind === "export-refs") {
    return readExportRefs(
      db,
      query.get("repo") ?? "",
      query.get("file") ?? "",
      query.get("name") ?? "",
      parsePageQuery(query),
    );
  }

  if (kind === "file-names") {
    return readFileNames(
      db,
      query.get("repo") ?? "",
      query.get("file") ?? "",
      parsePageQuery(query),
    );
  }

  if (kind === "file-edge-names") {
    return readFileEdgeNames(
      db,
      world,
      query,
    );
  }

  if (kind === "file-edges") {
    return readFileEdges(
      db,
      query.get("repo") ?? "",
      query.get("file") ?? "",
      query.get("direction") ?? "",
      parsePageQuery(query),
      world,
    );
  }

  if (kind === "repos") {
    if (query.has("page")) {
      return readRepoTable(db, parsePageQuery(query));
    }

    return readRepos(db);
  }

  if (kind === "files") {
    if (query.has("page")) {
      return readFileTable(
        db,
        parsePageQuery(query),
        query.get("test") === "0",
        query.get("repo"),
        query.get("prefix") ?? "",
      );
    }

    return readFiles(db);
  }

  if (kind === "chain") {
    return readChain(
      db,
      query.get("repo") ?? "",
      query.get("file") ?? undefined,
      Number(query.get("start")) || 1,
      Number(query.get("end")) || Number.MAX_SAFE_INTEGER,
    );
  }

  if (kind === "decls") {
    return readDeclPage(
      db,
      parsePageQuery(query),
      { hideTest: query.get("test") === "0", name: query.get("name") ?? "" },
    );
  }

  if (kind === "heat") {
    return readHeat(
      db,
      query.get("repo") ?? "",
      query.get("prefix") ?? "",
    );
  }

  if (kind === "symbol-places") {
    const repo = query.get("repo");

    if (repo == null || repo === "") {
      throw new SliceNotFound();
    }

    return readPlaces(
      db,
      repo,
      query.get("file") ?? "",
      query.get("symbol") ?? "",
      parsePageQuery(query),
    );
  }

  if (kind === "repo") {
    return readRepoRow(db, query.get("name") ?? "");
  }

  if (kind === "file") {
    return readFileRow(
      db,
      query.get("repo") ?? "",
      query.get("id") ?? "",
    );
  }

  if (kind === "decl") {
    return readDeclHead(
      db,
      query.get("repo") ?? "",
      query.get("file") ?? "",
      query.get("symbol") ?? "",
    );
  }

  return readSource(
    db,
    query.get("repo") ?? "",
    query.get("file") ?? "",
    query.get("line"),
    query.get("span"),
    query.get("start"),
    query.get("count"),
  );
}

function statusFor(error: ApiError | NotFound): number {
  if (!("code" in error)) {
    return 404;
  }

  if (error.code === "missingDb") {
    return 404;
  }

  if (error.code === "schemaMismatch") {
    return 409;
  }

  return 500;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", JSON_TYPE);
  res.end(JSON.stringify(body));
}

function acceptsGzip(header = ""): boolean {
  let wildcard = false;

  for (const part of header.toLowerCase().split(",")) {
    const [encoding, ...params] = part.trim().split(";");

    const quality = params.find((param) => param.trim().startsWith("q="));

    const accepted =
      quality === undefined || Number(quality.trim().slice(2)) > 0;

    if (encoding.trim() === "gzip") return accepted;

    if (encoding.trim() === "*") wildcard = accepted;
  }

  return wildcard;
}

async function sendGraph(
  req: IncomingMessage,
  res: ServerResponse,
  graph: unknown,
): Promise<void> {
  let body: string | Buffer = Buffer.isBuffer(graph)
    ? graph
    : JSON.stringify(graph);

  res.setHeader("Vary", "Accept-Encoding");

  if (
    body.length >= GRAPH_GZIP_MIN &&
    acceptsGzip(req.headers["accept-encoding"])
  ) {
    let compressed = Buffer.isBuffer(graph)
      ? compressedGraphs.get(graph)
      : undefined;

    if (!compressed) {
      compressed = compressGraph(body, { level: constants.Z_BEST_SPEED });

      if (Buffer.isBuffer(graph)) {
        compressed = compressed.catch((error: unknown) => {
          compressedGraphs.delete(graph);

          throw error;
        });

        compressedGraphs.set(graph, compressed);
      }
    }

    body = await compressed;
    res.setHeader("Content-Encoding", "gzip");
  }

  res.statusCode = 200;
  res.setHeader("Content-Type", JSON_TYPE);
  res.end(body);
}
