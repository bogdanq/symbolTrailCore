import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { SearchHit, SearchPage } from "../src/api/search/types.ts";
import { activeTerms, valuesOf } from "../src/shared/search/model.ts";
import type { EditorState } from "../src/shared/types/search.ts";
import {
  MAX_MATCH_CACHE_BYTES,
  readSearchSource,
  rememberSearchMatches,
} from "./source-search-cache.ts";
import type {
  BufferedSearchSource,
  SearchSource,
  SourceMatch,
} from "./source-search-cache.ts";

const PREVIEW_LINES = 6;
const SOURCE_READ_CONCURRENCY = 16;
const CACHED_MATCH_OVERHEAD_BYTES = 32;

type FileRow = { repo: string; path: string; absPath: string };

type DeclRow = {
  total: number;
  repo: string | null;
  path: string | null;
  line: number | null;
  text: string | null;
};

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

  const query = JSON.stringify([...new Set(terms)].sort());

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
        query,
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
      query,
      collector,
      signal,
    );
  }
}

async function collectSourceBatch(
  files: readonly FileRow[],
  world: string,
  terms: readonly string[],
  query: string,
  collector: SearchCollector,
  signal: AbortSignal,
): Promise<void> {
  // Читаем параллельно, но собираем страницу в исходном порядке файлов.
  const sources = await Promise.allSettled(
    files.map((file) =>
      readSearchSource(
        file.absPath,
        query,
        signal,
      ),
    ),
  );

  for (const [index, source] of sources.entries()) {
    signal.throwIfAborted();

    if (source.status === "rejected") {
      throw source.reason;
    }

    if (source.value.kind === "cached") {
      collectCachedSource(
        files[index],
        world,
        source.value,
        collector,
      );

      continue;
    }

    await collectSourceFile(
      files[index],
      world,
      terms,
      collector,
      signal,
      source.value.kind === "buffered" ? source.value : undefined,
    );
  }
}

function collectCachedSource(
  file: FileRow,
  world: string,
  source: Extract<SearchSource, { kind: "cached" }>,
  collector: SearchCollector,
): void {
  const start = Math.max(0, collector.start - collector.total);
  const end = Math.min(source.count, collector.end - collector.total);
  collector.total += source.count;

  if (start >= end) return;

  const matches = JSON.parse(source.hits.toString("utf8")) as SourceMatch[];

  for (let index = start; index < end; index += 1) {
    const [line, text] = matches[index];

    appendHit(collector, {
      world,
      repo: file.repo,
      path: file.path,
      line,
      text,
    });
  }
}

async function collectSourceFile(
  file: FileRow,
  world: string,
  terms: readonly string[],
  collector: SearchCollector,
  signal: AbortSignal,
  source?: BufferedSearchSource,
): Promise<void> {
  let line = 0;
  let cachedBytes = 0;
  let cacheable = source !== undefined && source.key !== null;
  const matches: SourceMatch[] = [];

  function collectLine(text: string): void {
    line += 1;

    if (terms.length > 0) {
      const lower = text.toLowerCase();

      if (!terms.some((term) => lower.includes(term))) {
        return;
      }

      if (cacheable) {
        cachedBytes +=
          Buffer.byteLength(text, "utf8") + CACHED_MATCH_OVERHEAD_BYTES;

        if (cachedBytes > MAX_MATCH_CACHE_BYTES) {
          cacheable = false;
          matches.length = 0;
        }

        else {
          matches.push([line, text]);
        }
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
    const texts = source.text.split(/\r\n|\r|\n/);
    const count = texts.length - (texts[texts.length - 1] === "" ? 1 : 0);

    for (let index = 0; index < count; index += 1) {
      signal.throwIfAborted();
      collectLine(texts[index]);
    }

    if (cacheable) rememberSearchMatches(source, matches);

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
  const offset = Math.max(0, collector.start - collector.total);

  const limit = Math.max(
    0,
    collector.end - Math.max(collector.start, collector.total),
  );

  const rows = db
    .prepare<{ repo: string; offset: number; limit: number }, DeclRow>(
      `
    WITH called AS MATERIALIZED (
      SELECT c.origin_symbol_id FROM file caller
      CROSS JOIN fact_file cf CROSS JOIN fact_data c
      JOIN fact_string symbol ON symbol.id = c.origin_symbol_id
      WHERE caller.repo = :repo AND caller.tag IS NULL
        AND cf.repo = caller.repo AND cf.file = caller.id
        AND c.repo = cf.repo AND c.file_id = cf.id AND c.role = 'call'
        AND symbol.value <> ''
      GROUP BY c.origin_symbol_id
    ), unused AS MATERIALIZED (
      SELECT f.id, ff.file, f.line FROM fact_file ff CROSS JOIN fact_data f
      WHERE ff.repo = :repo AND f.repo = ff.repo AND f.file_id = ff.id
        AND f.role = 'decl'
        AND f.symbol_id NOT IN (SELECT origin_symbol_id FROM called)
    ), page AS MATERIALIZED (
      SELECT id FROM unused ORDER BY file, line, id LIMIT :limit OFFSET :offset
    )
    SELECT totals.total, f.repo, ff.file AS path, f.line,
      CASE WHEN d.signature IS NOT NULL AND d.signature <> ''
        THEN f.name || ' ' || d.signature ELSE f.name END AS text
    FROM (SELECT COUNT(*) AS total FROM unused) totals
    LEFT JOIN page ON 1
    LEFT JOIN fact_data f ON f.id = page.id
    LEFT JOIN fact_file ff ON ff.repo = f.repo AND ff.id = f.file_id
    LEFT JOIN decl d ON d.fact_id = f.id
    ORDER BY ff.file, f.line, f.id
  `,
    )
    .all({ repo, offset, limit });

  collector.total += rows[0]?.total ?? 0;

  for (const row of rows) {
    if (
      row.repo === null ||
      row.path === null ||
      row.line === null ||
      row.text === null
    )
      continue;

    appendHit(collector, {
      world,
      repo: row.repo,
      path: row.path,
      line: row.line,
      text: row.text,
    });
  }
}
