import type { RefObject } from "react";
import type { SearchSuggestions } from "@/pages/search/types/search";
import type { EditorState } from "@/shared/types/search";

export type QueryFieldBindings = {
  editor: EditorState;
  suggestions: SearchSuggestions;
  inputRef: RefObject<HTMLInputElement | null>;
  onEdit: (next: EditorState) => void;
  onCommit: (next: EditorState) => void;
};
