import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { fetchSearch } from "@/api/search/client";
import { editorFromParams, editorParams } from "@/shared/search/model";
import { SEARCH_UNUSED_PARAM, SEARCH_UNUSED_PROD } from "@/shared/search/query";

export function searchResultsOptions(request: string) {
  return queryOptions({
    queryKey: ["search", "results", request],
    queryFn: async ({ signal }) => {
      const page = await fetchSearch(request, signal);
      const params = new URLSearchParams(request);

      return {
        page,
        query: editorParams(editorFromParams(params)).toString(),
        unused: params.get(SEARCH_UNUSED_PARAM) === SEARCH_UNUSED_PROD,
      };
    },
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
  });
}
