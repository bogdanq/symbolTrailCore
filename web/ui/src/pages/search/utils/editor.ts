import type { Suggestion } from "@/api/search/types";
import { addToken, parseQuery, takePredicate } from "@/shared/search/query";
import type { EditorState } from "@/shared/types/search";

export function applyDraft(state: EditorState, value: string): EditorState {
  if (!state.pending && /\s/.test(value)) {
    const parts = value.split(/\s+/);
    const last = parts.pop() ?? "";
    let tokens = state.tokens;

    for (const token of parseQuery(parts.join(" "))) {
      tokens = addToken(tokens, token);
    }

    const started = takePredicate(last);

    if (started) {
      return {
        tokens,
        pending: started.kind,
        draft: started.rest,
      };
    }

    return {
      tokens,
      pending: null,
      draft: last,
    };
  }

  if (!state.pending) {
    const started = takePredicate(value);

    if (started) {
      return {
        tokens: state.tokens,
        pending: started.kind,
        draft: started.rest,
      };
    }
  }

  return {
    tokens: state.tokens,
    pending: state.pending,
    draft: value,
  };
}

export function submitEditor(state: EditorState): EditorState {
  if (state.draft.trim()) {
    return commitTyped(state);
  }

  return {
    tokens: state.tokens,
    pending: null,
    draft: "",
  };
}

export function commitTyped(state: EditorState): EditorState {
  const value = state.draft.trim();

  if (!value) {
    return state;
  }

  if (state.pending) {
    return {
      tokens: addToken(state.tokens, {
        kind: state.pending,
        value,
      }),
      pending: null,
      draft: "",
    };
  }

  return {
    tokens: addToken(state.tokens, {
      kind: "term",
      value,
    }),
    pending: null,
    draft: "",
  };
}

export function applySuggestion(
  state: EditorState,
  item: Suggestion,
): EditorState {
  if (item.kind === "predicate" && item.filter) {
    return {
      tokens: state.tokens,
      pending: item.filter,
      draft: "",
    };
  }

  if (item.kind === "symbol") {
    return {
      tokens: addToken(state.tokens, {
        kind: "term",
        value: item.value,
      }),
      pending: null,
      draft: "",
    };
  }

  if (item.kind === "world" || item.kind === "repo" || item.kind === "file") {
    return {
      tokens: addToken(state.tokens, {
        kind: item.kind,
        value: item.value,
      }),
      pending: null,
      draft: "",
    };
  }

  return state;
}

export function backspace(state: EditorState): EditorState {
  if (state.draft.length > 0) {
    return state;
  }

  if (state.pending) {
    return {
      tokens: state.tokens,
      pending: null,
      draft: "",
    };
  }

  return {
    tokens: state.tokens.slice(0, -1),
    pending: null,
    draft: "",
  };
}

export function removeToken(state: EditorState, index: number): EditorState {
  return {
    tokens: state.tokens.filter((_, tokenIndex) => tokenIndex !== index),
    pending: state.pending,
    draft: state.draft,
  };
}

export function clearEditor(): EditorState {
  return {
    tokens: [],
    pending: null,
    draft: "",
  };
}
