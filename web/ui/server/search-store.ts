import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { SearchHit, SearchPage } from "../src/api/search/types.ts";
import { activeTerms, valuesOf } from "../src/shared/search/model.ts";
import type { EditorState } from "../src/shared/types/search.ts";

const PREVIEW_LINES = 6;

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

/** Literal substring matching preserves the UI contract, including punctuation. */
export async function collectSourceHits(
  db: IndexDb,
  world: string,
  state: EditorState,
  collector: SearchCollector,
  signal: AbortSignal,
): Promise<void> {
  const terms = activeTerms(state).map((term) => term.toLowerCase());

  for (const file of fileSelection(db, state)) {
    signal.throwIfAborted();
    const filePosition = collector.total;

    if (terms.length === 0) {
      collector.total += 1;

      if (filePosition < collector.start || filePosition >= collector.end) {
        continue;
      }
    }

    const stream = createReadStream(file.absPath, { encoding: "utf8", signal });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    let line = 0;

    try {
      for await (const text of lines) {
        signal.throwIfAborted();
        line += 1;

        if (terms.length > 0) {
          const lower = text.toLowerCase();

          if (!terms.some((term) => lower.includes(term))) {
            continue;
          }

          const position = collector.total++;

          if (position < collector.start || position >= collector.end) {
            continue;
          }
        }

        appendHit(collector, {
          world,
          repo: file.repo,
          path: file.path,
          line,
          text,
        });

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
