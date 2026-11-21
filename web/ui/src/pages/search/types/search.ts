import type { SuggestResult } from "@/api/search/types";

export type SearchSuggestions = SuggestResult & {
  loading?: boolean;
  error?: string;
  end?: boolean;
  loadMore?: () => void;
  retry?: () => void;
};
