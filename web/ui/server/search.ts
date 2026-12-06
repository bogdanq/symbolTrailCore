import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { indexCatalogPath } from "../../../src/index-home.ts";
import { indexDbPath } from "../../../src/sqlite/db-path.ts";
import { indexDbRelative } from "../../../src/sqlite/db-path.ts";
import { openIndexRead } from "../../../src/sqlite/open.ts";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import {
  readSchemaVersion,
  SCHEMA_VERSION,
} from "../../../src/sqlite/schema.ts";
import type { SearchPage, SuggestResult } from "../src/api/search/types.ts";
import {
  queryIsActive,
  editorFromParams,
  valuesOf,
} from "../src/shared/search/model.ts";
import { PREDICATES } from "../src/shared/search/query.ts";
import type { EditorState } from "../src/shared/types/search.ts";
import { parsePageQuery } from "./page.ts";
import {
  collectSourceHits,
  collectUnusedHits,
  isUnused,
  searchCollector,
} from "./search-store.ts";
import { closeQuiet, ioError, repoRoot } from "./sql-util.ts";
import { readSuggestionPage, SuggestionCursorError } from "./suggestions.ts";

const JSON_TYPE = "application/json; charset=utf-8";

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", JSON_TYPE);
  res.end(JSON.stringify(body));
}

export function searchMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  root = repoRoot,
): boolean {
  const url = new URL(req.url ?? "", "http://127.0.0.1");

  if (
    url.pathname !== "/api/search" &&
    url.pathname !== "/api/search/suggest"
  ) {
    return false;
  }

  if (req.method !== "GET") {
    send(
      res,
      405,
      { message: "метод не поддерживается" },
    );

    return true;
  }

  const controller = new AbortController();

  const abort = () => controller.abort();

  res.once("close", abort);

  void serve(
    url,
    root,
    controller.signal,
  )
    .then((body) => {
      if (!controller.signal.aborted) {
        send(
          res,
          200,
          body,
        );
      }
    })
    .catch((error: unknown) => {
      if (controller.signal.aborted) {
        return;
      }

      if (error instanceof SuggestionCursorError) {
        send(
          res,
          400,
          { message: error.message },
        );

        return;
      }

      send(
        res,
        500,
        ioError(error),
      );
    })
    .finally(() => res.off("close", abort));

  return true;
}

async function worldNames(root: string): Promise<string[]> {
  const text = await readFile(indexCatalogPath(root), "utf8");

  const value: unknown = JSON.parse(text);

  if (
    typeof value !== "object" ||
    value === null ||
    !("db" in value) ||
    !Array.isArray(value.db)
  ) {
    throw new Error("index-roots");
  }

  const names = new Set<string>();

  for (const item of value.db) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("root" in item) ||
      typeof item.root !== "string" ||
      item.root === ""
    ) {
      throw new Error("index-roots");
    }

    indexDbRelative(item.root);
    names.add(item.root);
  }

  return [...names].sort();
}

function openWorld(root: string, world: string): IndexDb | null {
  const dbPath = indexDbPath(world, root);
  let db: IndexDb;

  try {
    db = openIndexRead(dbPath);
  }

  catch (error: unknown) {
    if (
      error instanceof Error &&
      error.message.startsWith("unable to open database file:")
    ) {
      return null;
    }

    throw error;
  }

  try {
    if (readSchemaVersion(db) !== SCHEMA_VERSION) {
      closeQuiet(db);

      return null;
    }
  }

  catch (error: unknown) {
    closeQuiet(db);

    throw error;
  }

  return db;
}

function selectedWorlds(names: string[], state: EditorState): string[] {
  const selected = new Set(valuesOf(state.tokens, "world"));

  const draft =
    state.pending === "world" ? state.draft.trim().toLowerCase() : "";

  return names.filter((name) => {
    const lower = name.toLowerCase();

    return (
      (selected.size === 0 || selected.has(lower)) && lower.includes(draft)
    );
  });
}

async function serve(
  url: URL,
  root: string,
  signal: AbortSignal,
): Promise<SearchPage | SuggestResult> {
  const committed = editorFromParams(url.searchParams);
  const kind = url.searchParams.get("kind");

  const state: EditorState =
    url.pathname === "/api/search/suggest"
      ? {
          ...committed,
          pending:
            kind === "world" || kind === "repo" || kind === "file"
              ? kind
              : null,
          draft: url.searchParams.get("value") ?? "",
        }
      : committed;

  if (url.pathname === "/api/search/suggest" && state.pending === null) {
    const draft = state.draft.trim().toLowerCase();

    return {
      items: PREDICATES.filter((item) =>
        item.aliases.some((alias) => alias.startsWith(draft)),
      ).map((item) => ({
        id: `predicate:${item.kind}`,
        kind: "predicate",
        label: item.label,
        hint: item.hint,
        value: item.kind,
        filter: item.kind,
      })),
      emptyLabel: "",
      overflowNote: "",
      nextCursor: null,
    };
  }

  const page = parsePageQuery(url.searchParams);
  const unused = isUnused(state, url.searchParams.get("unused") === "prod");
  const collector = searchCollector(page.page, page.pageSize);

  const unit =
    unused ||
    state.tokens.some((token) => token.kind === "term") ||
    (!state.pending && state.draft.trim() !== "")
      ? "hits"
      : "files";

  if (url.pathname === "/api/search" && !queryIsActive(state)) {
    return {
      groups: [],
      total: 0,
      page: page.page,
      pageSize: page.pageSize,
      unit,
    };
  }

  const names = await worldNames(root);
  signal.throwIfAborted();

  if (url.pathname === "/api/search/suggest") {
    return readSuggestionPage({
      names,
      state,
      signal,
      pageSize: page.pageSize,
      cursor: page.cursor,
      openWorld: (world) => openWorld(root, world),
    });
  }

  const worlds = unused
    ? names.filter(
        (name) =>
          name === state.tokens.find((token) => token.kind === "world")?.value,
      )
    : selectedWorlds(names, state);

  for (const world of worlds) {
    signal.throwIfAborted();
    const db = openWorld(root, world);

    if (db === null) {
      continue;
    }

    try {
      if (unused) {
        collectUnusedHits(
          db,
          world,
          state,
          collector,
        );
      }

      else {
        await collectSourceHits(
          db,
          world,
          state,
          collector,
          signal,
        );
      }
    }

    finally {
      closeQuiet(db);
    }
  }

  return {
    groups: [...collector.groups.values()],
    total: collector.total,
    page: page.page,
    pageSize: page.pageSize,
    unit,
  };
}
