import type { EditorState, FilterKind, QueryToken } from "../types/search.ts";
import { isPredicatePrefix, parseQuery, serializeQuery } from "./query.ts";

function editorFromQuery(q: string): EditorState {
  return { tokens: parseQuery(q), pending: null, draft: "" };
}

export function activeTerms(state: EditorState): string[] {
  const terms: string[] = [];

  for (const token of state.tokens) {
    if (token.kind === "term") {
      terms.push(token.value);
    }
  }

  const draft = state.draft.trim();

  if (!state.pending && draft && !isPredicatePrefix(draft)) {
    terms.push(draft);
  }

  return terms;
}

export function valuesOf(
  tokens: readonly QueryToken[],
  kind: FilterKind,
): string[] {
  const values: string[] = [];

  for (const token of tokens) {
    if (token.kind === kind) {
      values.push(token.value.toLowerCase());
    }
  }

  return values;
}

/** Only submitted tags and words belong in the URL. */
export function editorFromParams(params: URLSearchParams): EditorState {
  return editorFromQuery(params.get("q") ?? "");
}

export function editorParams(state: EditorState): URLSearchParams {
  const params = new URLSearchParams();
  const q = serializeQuery(state.tokens);

  if (q) {
    params.set("q", q);
  }

  return params;
}

export function committedParams(state: EditorState): URLSearchParams {
  return editorParams({ tokens: state.tokens, pending: null, draft: "" });
}

export function pageNumber(raw: string | null): number {
  const value = Number(raw);

  return raw !== null && /^\d+$/.test(raw) && Number.isSafeInteger(value)
    ? value
    : 0;
}

export function queryIsActive(state: EditorState): boolean {
  if (state.tokens.length > 0) {
    return true;
  }

  const draft = state.draft.trim();

  if (state.pending && draft) {
    return true;
  }

  if (!state.pending && draft && !isPredicatePrefix(draft)) {
    return true;
  }

  return false;
}
