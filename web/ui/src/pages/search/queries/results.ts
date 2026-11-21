import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { fetchSearch } from "@/api/search/client";
import { editorFromParams, editorParams } from "@/shared/search/model";

export function searchResultsOptions(request: string) {
  const params = new URLSearchParams(request);
  const query = editorParams(editorFromParams(params)).toString();
  const unused = params.get("unused") === "prod";

  return queryOptions({
    queryKey: ["search", "results", request],
    queryFn: async ({ signal }) => ({
      page: await fetchSearch(request, signal),
      query,
      unused,
    }),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
  });
}
