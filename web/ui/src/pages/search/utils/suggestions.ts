import type { SuggestResult } from "@/api/search/types";
import { PREDICATES, serializeQuery } from "@/shared/search/query";
import type { EditorState } from "@/shared/types/search";

export const EMPTY_SUGGESTIONS: SuggestResult = {
  items: [],
  emptyLabel: "",
  overflowNote: "",
  nextCursor: null,
};

export function suggestionRequest(state: EditorState): string | null {
  if (state.pending === null) {
    return null;
  }

  const params = new URLSearchParams({
    q: serializeQuery(state.tokens.filter((token) => token.kind !== "term")),
    kind: state.pending,
    value: state.draft.trim().toLowerCase(),
  });

  return params.toString();
}

export function suggestionScope(request: string): string {
  const params = new URLSearchParams(request);
  params.delete("value");

  return params.toString();
}

export function localSuggestions(value: string): SuggestResult {
  const draft = value.trim().toLowerCase();

  return {
    ...EMPTY_SUGGESTIONS,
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
  };
}
