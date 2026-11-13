import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { SearchHit, SearchPage } from "../src/api/search/types.ts";
import { activeTerms, valuesOf } from "../src/shared/search/model.ts";
import type { EditorState } from "../src/shared/types/search.ts";

const PREVIEW_LINES = 6;
const SOURCE_READ_CONCURRENCY = 16;
const MAX_BUFFERED_SOURCE_BYTES = 1024 * 1024;

type FileRow = { repo: string; path: string; absPath: string };

type DeclRow = { repo: string; path: string; line: number; text: string };

type SearchCollector = {
  total: number;
  start: number;
  end: number;
  groups: Map<string, SearchPage["groups"][number]>;
};

export function searchCollector(
  page: number,
  pageSize: number,
): SearchCollector {
  const start = page * pageSize;

  return { total: 0, start, end: start + pageSize, groups: new Map() };
}

function appendHit(collector: SearchCollector, hit: SearchHit): void {
  const key = `${hit.world}\0${hit.repo}\0${hit.path}`;
  const group = collector.groups.get(key);

  // The request-local builder stores at most one page, never the whole result set.
  if (group) {
    group.hits.push(hit);

    return;
  }

  collector.groups.set(key, {
    world: hit.world,
    repo: hit.repo,
    path: hit.path,
    hits: [hit],
  });
}

export function isUnused(state: EditorState, unused: boolean): boolean {
  return (
    unused &&
    valuesOf(state.tokens, "world").length > 0 &&
    valuesOf(state.tokens, "repo").length > 0
  );
}

function fileSelection(db: IndexDb, state: EditorState) {
  const repos = valuesOf(state.tokens, "repo");
  const paths = valuesOf(state.tokens, "file");
  const draft = state.draft.trim().toLowerCase();
  const clauses: string[] = [];
  const bindings: string[] = [];

  db.function(
    "search_lower",
    { deterministic: true },
    (value: unknown) => {
      return typeof value === "string" ? value.toLowerCase() : "";
    },
  );

  if (repos.length > 0) {
    clauses.push(`search_lower(repo) IN (${repos.map(() => "?").join(",")})`);
    bindings.push(...repos);
  }

  if (state.pending === "repo" && draft) {
    clauses.push("instr(search_lower(repo), ?) > 0");
    bindings.push(draft);
  }

  if (state.pending === "file" && draft) {
    paths.push(draft);
  }

  if (paths.length > 0) {
    clauses.push(
      `(${paths.map(() => "instr(search_lower(id), ?) > 0").join(" OR ")})`,
    );

    bindings.push(...paths);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";

  return db
    .prepare<string[], FileRow>(
      `
    SELECT repo, id AS path, abs_path AS absPath
    FROM file ${where}
    ORDER BY repo COLLATE BINARY, id COLLATE BINARY
  `,
    )
    .iterate(...bindings);
}

/** Буквальный поиск подстрок сохраняет пунктуацию и регистр исходных строк. */
export async function collectSourceHits(
  db: IndexDb,
  world: string,
  state: EditorState,
  collector: SearchCollector,
  signal: AbortSignal,
): Promise<void> {
  const terms = activeTerms(state).map((term) => term.toLowerCase());

  let batch: FileRow[] = [];

  for (const file of fileSelection(db, state)) {
    signal.throwIfAborted();

    if (terms.length === 0) {
      const position = collector.total++;

      if (position < collector.start || position >= collector.end) {
        continue;
      }

      await collectSourceFile(
        file,
        world,
        terms,
        collector,
        signal,
      );

      continue;
    }

    batch.push(file);

    if (batch.length === SOURCE_READ_CONCURRENCY) {
      await collectSourceBatch(
        batch,
        world,
        terms,
        collector,
        signal,
      );

      batch = [];
    }
  }

  if (batch.length > 0) {
    await collectSourceBatch(
      batch,
      world,
      terms,
      collector,
      signal,
    );
  }
}

async function collectSourceBatch(
  files: readonly FileRow[],
  world: string,
  terms: readonly string[],
  collector: SearchCollector,
  signal: AbortSignal,
): Promise<void> {
  // Читаем параллельно, но собираем страницу в исходном порядке файлов.
  const sources = await Promise.allSettled(
    files.map(async (file) => {
      const info = await stat(file.absPath);
      signal.throwIfAborted();

      if (info.size > MAX_BUFFERED_SOURCE_BYTES) {
        return undefined;
      }

      return readFile(file.absPath, { encoding: "utf8", signal });
    }),
  );

  for (const [index, source] of sources.entries()) {
    signal.throwIfAborted();

    if (source.status === "rejected") {
      throw source.reason;
    }

    await collectSourceFile(
      files[index],
      world,
      terms,
      collector,
      signal,
      source.value,
    );
  }
}

async function collectSourceFile(
  file: FileRow,
  world: string,
  terms: readonly string[],
  collector: SearchCollector,
  signal: AbortSignal,
  source?: string,
): Promise<void> {
  let line = 0;

  function collectLine(text: string): void {
    line += 1;

    if (terms.length > 0) {
      const lower = text.toLowerCase();

      if (!terms.some((term) => lower.includes(term))) {
        return;
      }

      const position = collector.total++;

      if (position < collector.start || position >= collector.end) {
        return;
      }
    }

    appendHit(collector, {
      world,
      repo: file.repo,
      path: file.path,
      line,
      text,
    });
  }

  if (source !== undefined) {
    const texts = source.split(/\r\n|\r|\n/);
    const count = texts.length - (texts[texts.length - 1] === "" ? 1 : 0);

    for (let index = 0; index < count; index += 1) {
      collectLine(texts[index]);
    }

    return;
  }

  const stream = createReadStream(file.absPath, { encoding: "utf8", signal });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });

  try {
    for await (const text of lines) {
      signal.throwIfAborted();
      collectLine(text);

      if (terms.length === 0 && line >= PREVIEW_LINES) {
        break;
      }
    }

    if (line === 0 && terms.length === 0) {
      appendHit(collector, {
        world,
        repo: file.repo,
        path: file.path,
        line: 1,
        text: "",
      });
    }
  }

  finally {
    lines.close();
    stream.destroy();
  }
}

export function collectUnusedHits(
  db: IndexDb,
  world: string,
  state: EditorState,
  collector: SearchCollector,
): void {
  const repo = state.tokens.find((token) => token.kind === "repo")?.value ?? "";

  const rows = db
    .prepare<[string], DeclRow>(
      `
    SELECT f.repo, f.file AS path, f.line,
      CASE WHEN d.signature IS NOT NULL AND d.signature <> ''
        THEN f.name || ' ' || d.signature ELSE f.name END AS text
    FROM fact f
    LEFT JOIN decl d ON d.fact_id = f.id
    WHERE f.repo = ? AND f.role = 'decl'
      AND NOT EXISTS (
        SELECT 1 FROM fact c
        JOIN file caller ON caller.repo = c.repo AND caller.id = c.file
        WHERE c.repo = f.repo AND c.role = 'call'
          AND c.origin_symbol = f.symbol AND c.origin_symbol <> ''
          AND caller.tag IS NULL
      )
    ORDER BY f.repo, f.file, f.line, f.id
  `,
    )
    .iterate(repo);

  for (const row of rows) {
    const position = collector.total++;

    if (position >= collector.start && position < collector.end) {
      appendHit(collector, { world, ...row });
    }
  }
}
