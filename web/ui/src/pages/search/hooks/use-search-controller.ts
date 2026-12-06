import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { FileGroup } from "@/api/search/types";
import { usePageRecovery } from "@/shared/hooks/use-page-recovery";
import { useQueryRetry } from "@/shared/hooks/use-query-retry";
import {
  activeTerms,
  committedParams,
  editorFromParams,
  editorParams,
  pageNumber,
  queryIsActive,
} from "@/shared/search/model";
import {
  SEARCH_LINE_PARAM,
  SEARCH_UNUSED_PARAM,
  SEARCH_UNUSED_PROD,
} from "@/shared/search/query";
import type { EditorState } from "@/shared/types/search";
import { formatNumber } from "@/shared/utils/format";
import { pageCountOf } from "@/shared/utils/pagination";
import { withPage } from "@/shared/utils/table-query";
import { SEARCH_PAGE_PARAM, SEARCH_PAGE_SIZE } from "../constants/search";
import { searchResultsOptions } from "../queries/results";
import { ru } from "../utils/labels";
import { useSearchSuggestions } from "./use-search-suggestions";

const NO_GROUPS: FileGroup[] = [];

const RECOVERY_RESET_KEYS = [SEARCH_LINE_PARAM] as const;
const FILE_UNIT = ["файл", "файла", "файлов"] as const;
const MATCH_UNIT = ["совпадение", "совпадения", "совпадений"] as const;

function useSearchResults({
  active,
  committed,
  unused,
  requestedPage,
}: {
  active: boolean;
  committed: string;
  unused: boolean;
  requestedPage: number;
}) {
  const request = new URLSearchParams(committed);
  request.set(SEARCH_PAGE_PARAM, String(requestedPage));
  request.set("pageSize", String(SEARCH_PAGE_SIZE));

  if (unused) request.set(SEARCH_UNUSED_PARAM, SEARCH_UNUSED_PROD);

  const results = useQuery({
    ...searchResultsOptions(request.toString()),
    enabled: active,
  });

  const recovering = usePageRecovery(
    {
      data: results.data?.page,
      status: results.status,
      isEnabled: results.isEnabled,
      isPlaceholderData: results.isPlaceholderData,
    },
    SEARCH_PAGE_PARAM,
    RECOVERY_RESET_KEYS,
  );

  const retry = useQueryRetry(results);
  const displayedQuery = results.data?.query ?? committed;

  const displayedEditor = useMemo(
    () => editorFromParams(new URLSearchParams(displayedQuery)),
    [displayedQuery],
  );

  const terms = useMemo(() => activeTerms(displayedEditor), [displayedEditor]);

  const resultPage = results.data?.page;
  const total = resultPage?.total ?? 0;
  const page = resultPage?.page ?? requestedPage;
  const pageCount = pageCountOf(total, SEARCH_PAGE_SIZE);

  const [one, few, many] =
    resultPage?.unit === "files" ? FILE_UNIT : MATCH_UNIT;

  const dataReady = active && resultPage !== undefined && !recovering;
  const fetching = results.isFetching;

  return {
    active,
    pending: active && (recovering || (results.isPending && !resultPage)),
    fetching: active && fetching,
    error: active && results.isError ? results.error : null,
    retry,
    groups: dataReady ? resultPage.groups : NO_GROUPS,
    terms,
    tokens: displayedEditor.tokens,
    unused: results.data?.unused ?? unused,
    totalLabel: ru(
      total,
      one,
      few,
      many,
    ),
    page,
    previousDisabled: page === 0 || fetching,
    nextDisabled: page >= pageCount - 1 || fetching,
    pageLabel: `${formatNumber(page + 1)} / ${formatNumber(pageCount)}`,
    hasPages: dataReady && (total > SEARCH_PAGE_SIZE || page > 0),
  };
}

export function useSearchController() {
  const [params, setParams] = useSearchParams();
  const location = params.toString();

  const current = useMemo(() => editorFromParams(params), [params]);

  const [field, setField] = useState(() => ({ location, editor: current }));

  const editor = field.location === location ? field.editor : current;

  if (field.location !== location) {
    setField({ location, editor: current });
  }

  const committed = editorParams(current).toString();
  const unused = params.get(SEARCH_UNUSED_PARAM) === SEARCH_UNUSED_PROD;

  const { page, retry, ...results } = useSearchResults({
    active: queryIsActive(current),
    committed,
    unused,
    requestedPage: pageNumber(params.get(SEARCH_PAGE_PARAM)),
  });

  const suggestions = useSearchSuggestions(editor);

  const edit = useCallback(
    (next: EditorState) => setField({ location, editor: next }),
    [location],
  );

  const commit = useCallback(
    (next: EditorState) => {
      const nextParams = committedParams(next);
      // Редактор обновляется сразу, а роутер может применить URL позже.
      edit(next);

      if (nextParams.toString() === committed) {
        retry();

        return;
      }

      if (unused) nextParams.set(SEARCH_UNUSED_PARAM, SEARCH_UNUSED_PROD);

      setParams(nextParams);
    },
    [committed, edit, retry, setParams, unused],
  );

  const onPage = useCallback(
    (nextPage: number) => {
      const next = withPage(
        params,
        SEARCH_PAGE_PARAM,
        nextPage,
      );

      next.delete(SEARCH_LINE_PARAM);
      setParams(next);
    },
    [params, setParams],
  );

  const previousPage = useCallback(() => onPage(page - 1), [onPage, page]);

  const nextPage = useCallback(() => onPage(page + 1), [onPage, page]);

  return {
    ...results,
    ...suggestions,
    editor,
    edit,
    commit,
    retry,
    openLine: pageNumber(params.get(SEARCH_LINE_PARAM)),
    previousPage,
    nextPage,
  };
}
