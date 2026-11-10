import { createHash } from "node:crypto";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { Suggestion, SuggestResult } from "../src/api/search/types.ts";
import { valuesOf } from "../src/shared/search/model.ts";
import type { EditorState } from "../src/shared/types/search.ts";
import { closeQuiet } from "./sql-util.ts";

const MATCH_RANK = { exact: 0, prefix: 1, substring: 2 };

type Candidate = {
  rank: number;
  value: string;
  repo: string;
  world: string;
};

type SuggestionRequest = {
  names: string[];
  state: EditorState;
  signal: AbortSignal;
  pageSize: number;
  cursor: string | null;
  openWorld: (world: string) => IndexDb | null;
};

export class SuggestionCursorError extends Error {
  constructor() {
    super("курсор подсказок не соответствует запросу");
  }
}

export function readSuggestionPage({
  names,
  state,
  signal,
  pageSize,
  cursor,
  openWorld,
}: SuggestionRequest): SuggestResult {
  const kind = state.pending;

  if (kind === null) {
    throw new Error("нет вида подсказки");
  }

  const draft = state.draft.trim().toLowerCase();

  const scope = createHash("sha256")
    .update(
      JSON.stringify({
        kind,
        draft,
        tokens: state.tokens
          .filter((token) => token.kind !== "term")
          .map((token) => `${token.kind}:${token.value.toLowerCase()}`)
          .sort(),
      }),
    )
    .digest("hex");

  const after = readCursor(cursor, scope);
  const taken = new Set(valuesOf(state.tokens, kind));
  const worlds = new Set(valuesOf(state.tokens, "world"));
  const candidates: Candidate[] = [];
  const limit = pageSize + 1;

  for (const world of names) {
    signal.throwIfAborted();

    if (kind === "world") {
      const candidate = {
        rank: MATCH_RANK.exact,
        value: world,
        repo: "",
        world,
      };

      if (
        !taken.has(world.toLowerCase()) &&
        world.toLowerCase().includes(draft) &&
        (after === null || compareCandidate(candidate, after) > 0)
      ) {
        candidates.push(candidate);
      }
    }

    else if (worlds.size === 0 || worlds.has(world.toLowerCase())) {
      const db = openWorld(world);

      if (db === null) {
        continue;
      }

      try {
        candidates.push(
          ...readCandidates(db, {
            world,
            state,
            draft,
            taken,
            after,
            limit,
          }),
        );
      }

      finally {
        closeQuiet(db);
      }
    }

    // Each database returns only its best bounded suffix; keep a bounded merge.
    candidates.sort(compareCandidate);
    candidates.splice(limit);
  }

  const hasMore = candidates.length > pageSize;
  const visible = hasMore ? candidates.slice(0, pageSize) : candidates;

  const items: Suggestion[] = visible.map((row) => ({
    id: JSON.stringify([kind, row.world, row.repo, row.value]),
    kind,
    label: row.value,
    hint:
      kind === "world"
        ? "индекс"
        : kind === "repo"
          ? row.world
          : `${row.world} / ${row.repo}`,
    value: row.value,
  }));

  return {
    items,
    emptyLabel: items.length === 0 ? "ничего не найдено" : "",
    overflowNote: "",
    nextCursor: hasMore
      ? Buffer.from(
          JSON.stringify({ scope, after: visible[visible.length - 1] }),
        ).toString("base64url")
      : null,
  };
}

function readCursor(raw: string | null, scope: string): Candidate | null {
  if (raw === null) {
    return null;
  }

  let value: unknown;

  try {
    value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  }

  catch {
    throw new SuggestionCursorError();
  }

  if (
    typeof value !== "object" ||
    value === null ||
    !("scope" in value) ||
    value.scope !== scope ||
    !("after" in value)
  ) {
    throw new SuggestionCursorError();
  }

  const after = value.after;

  if (
    typeof after !== "object" ||
    after === null ||
    !("rank" in after) ||
    typeof after.rank !== "number" ||
    ![MATCH_RANK.exact, MATCH_RANK.prefix, MATCH_RANK.substring].includes(
      after.rank,
    ) ||
    !("value" in after) ||
    typeof after.value !== "string" ||
    !("repo" in after) ||
    typeof after.repo !== "string" ||
    !("world" in after) ||
    typeof after.world !== "string"
  ) {
    throw new SuggestionCursorError();
  }

  return {
    rank: after.rank,
    value: after.value,
    repo: after.repo,
    world: after.world,
  };
}

function compareCandidate(left: Candidate, right: Candidate): number {
  return (
    left.rank - right.rank ||
    Buffer.compare(Buffer.from(left.value), Buffer.from(right.value)) ||
    Buffer.compare(Buffer.from(left.repo), Buffer.from(right.repo)) ||
    Buffer.compare(Buffer.from(left.world), Buffer.from(right.world))
  );
}

type CandidateQuery = {
  world: string;
  state: EditorState;
  draft: string;
  taken: ReadonlySet<string>;
  after: Candidate | null;
  limit: number;
};

function readCandidates(
  db: IndexDb,
  { world, state, draft, taken, after, limit }: CandidateQuery,
): Candidate[] {
  const file = state.pending === "file";
  const column = file ? "id" : "name";
  const repoColumn = file ? "repo" : "name";
  const table = file ? "file" : "repo";

  const rank = file
    ? `CASE WHEN search_lower(id) = ? THEN ${MATCH_RANK.exact} WHEN instr(search_lower(id), ?) = 1 THEN ${MATCH_RANK.prefix} ELSE ${MATCH_RANK.substring} END`
    : String(MATCH_RANK.exact);

  const bindings: (string | number)[] = file
    ? [draft, draft, world, draft]
    : [world, draft];

  const clauses = [`instr(search_lower(${column}), ?) > 0`];
  const repos = valuesOf(state.tokens, "repo");

  db.function(
    "search_lower",
    { deterministic: true },
    (value: unknown) => {
      return typeof value === "string" ? value.toLowerCase() : "";
    },
  );

  if (taken.size > 0) {
    clauses.push(
      `search_lower(${column}) NOT IN (${[...taken].map(() => "?").join(",")})`,
    );

    bindings.push(...taken);
  }

  if (file && repos.length > 0) {
    clauses.push(`search_lower(repo) IN (${repos.map(() => "?").join(",")})`);
    bindings.push(...repos);
  }

  if (after !== null) {
    bindings.push(
      after.rank,
      after.value,
      after.repo,
      after.world,
    );
  }

  bindings.push(limit);

  return db
    .prepare<(string | number)[], Candidate>(
      `
    WITH candidates AS (
      SELECT ${rank} AS rank, ${column} AS value, ${repoColumn} AS repo, ? AS world
      FROM ${table} WHERE ${clauses.join(" AND ")}
    )
    SELECT rank, value, repo, world FROM candidates
    ${after === null ? "" : "WHERE (rank, value COLLATE BINARY, repo COLLATE BINARY, world COLLATE BINARY) > (?, ?, ?, ?)"}
    ORDER BY rank, value COLLATE BINARY, repo COLLATE BINARY, world COLLATE BINARY LIMIT ?
  `,
    )
    .all(...bindings);
}
