import {
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchSuggestions } from "@/api/search/client";
import { SUGGESTIONS_STALE_MS } from "@/pages/search/constants/search";
import type { SearchSuggestions } from "@/pages/search/types/search";
import { createSearchDebounce } from "@/pages/search/utils/debounce";
import {
  EMPTY_SUGGESTIONS,
  localSuggestions,
  suggestionRequest,
  suggestionScope,
} from "@/pages/search/utils/suggestions";
import { textOf } from "@/shared/components/query-error";
import type { EditorState } from "@/shared/types/search";

export function useSearchSuggestions(editor: EditorState) {
  const queryClient = useQueryClient();
  const input = suggestionRequest(editor);
  const [request, setRequest] = useState(input);
  const waiting = input !== request;

  const debounce = useMemo(() => createSearchDebounce(setRequest), []);

  const query = useInfiniteQuery({
    queryKey: ["search", "suggestions", request],
    initialPageParam: null as string | null,
    queryFn: async ({ signal, pageParam }) => {
      const params = new URLSearchParams(request ?? "");

      if (pageParam !== null) {
        params.set("cursor", pageParam);
      }

      return {
        scope: suggestionScope(request ?? ""),
        result: await fetchSuggestions(params.toString(), signal),
      };
    },
    getNextPageParam: (last) => last.result.nextCursor,
    enabled: input !== null && !waiting,
    placeholderData: keepPreviousData,
    staleTime: SUGGESTIONS_STALE_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  useEffect(() => {
    if (!waiting) {
      return;
    }

    void queryClient.cancelQueries({ queryKey: ["search", "suggestions"] });

    if (input === null) {
      setRequest(null);

      return;
    }

    debounce.schedule(input);

    return debounce.cancel;
  }, [input, waiting, queryClient, debounce]);

  const loadMore = useCallback(() => {
    if (
      !waiting &&
      !query.isPlaceholderData &&
      query.hasNextPage &&
      !query.isFetching &&
      !query.isFetchNextPageError
    ) {
      void query.fetchNextPage({ cancelRefetch: false });
    }
  }, [
    waiting,
    query.isPlaceholderData,
    query.hasNextPage,
    query.isFetching,
    query.isFetchNextPageError,
    query.fetchNextPage,
  ]);

  const retry = useCallback(() => {
    if (waiting || query.isPlaceholderData) {
      return;
    }

    if (query.isFetchNextPageError) {
      void query.fetchNextPage({ cancelRefetch: false });
    }

    else {
      void query.refetch();
    }
  }, [
    waiting,
    query.isPlaceholderData,
    query.isFetchNextPageError,
    query.fetchNextPage,
    query.refetch,
  ]);

  const visible =
    input !== null && query.data?.pages[0]?.scope === suggestionScope(input)
      ? query.data.pages
      : [];

  const result = useMemo(
    () => ({
      ...EMPTY_SUGGESTIONS,
      items: visible.flatMap((page) => page.result.items),
      emptyLabel: visible[0]?.result.emptyLabel ?? "",
      nextCursor: visible.at(-1)?.result.nextCursor ?? null,
    }),
    [visible],
  );

  const error = input !== null && !waiting && query.status === "error";

  const suggestions: SearchSuggestions =
    input === null
      ? localSuggestions(editor.draft)
      : {
          ...result,
          loading: waiting || query.isFetching,
          error: error ? textOf(query.error) : undefined,
          end:
            !waiting &&
            !query.isPlaceholderData &&
            visible.length > 0 &&
            !query.hasNextPage,
          loadMore,
          retry,
        };

  return { suggestions, suggestionsError: error, retrySuggestions: retry };
}
