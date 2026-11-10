import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { FileGroup } from "@/api/search/types";
import { SEARCH_PAGE_SIZE } from "@/pages/search/constants/search";
import { searchResultsOptions } from "@/pages/search/queries/results";
import { submitEditor } from "@/pages/search/utils/editor";
import { useSearchSuggestions } from "./use-search-suggestions";
import { usePageRecovery } from "@/shared/hooks/use-page-recovery";
import {
  queryIsActive,
  activeTerms,
  committedParams,
  editorFromParams,
  editorParams,
  pageNumber,
} from "@/shared/search/model";
import type { EditorState } from "@/shared/types/search";
import { ru } from "../utils/labels";

const NO_GROUPS: FileGroup[] = [];

const RECOVERY_RESET_KEYS = ["line"] as const;

export function useSearchController() {
  const [params, setParams] = useSearchParams();
  const location = params.toString();

  const [field, setField] = useState(() => ({
    location,
    editor: editorFromParams(params),
  }));

  const current = useMemo(() => editorFromParams(params), [params]);

  const editor = field.location === location ? field.editor : current;

  if (field.location !== location) {
    setField({ location, editor: current });
  }

  const committed = editorParams(current).toString();
  const active = queryIsActive(current);
  const unused = params.get("unused") === "prod";
  const requestedPage = pageNumber(params.get("page"));

  const request = new URLSearchParams(committed);
  request.set("page", String(requestedPage));
  request.set("pageSize", String(SEARCH_PAGE_SIZE));

  if (unused) {
    request.set("unused", "prod");
  }

  const requestKey = request.toString();

  const results = useQuery({
    ...searchResultsOptions(requestKey),
    enabled: active,
  });

  const recovering = usePageRecovery(
    {
      data: results.data?.page,
      status: results.status,
      isEnabled: results.isEnabled,
      isPlaceholderData: results.isPlaceholderData,
    },
    "page",
    RECOVERY_RESET_KEYS,
  );

  const suggestions = useSearchSuggestions(editor);

  const edit = useCallback(
    (next: EditorState) => {
      setField({ location, editor: next });
    },
    [location],
  );

  const commit = useCallback(
    (next: EditorState) => {
      const nextParams = committedParams(next);
      const nextQuery = nextParams.toString();
      // The editor changes now; the router may publish its URL in a later transition.
      setField({ location, editor: next });

      if (nextQuery === committed) {
        void results.refetch();

        return;
      }

      if (unused) {
        nextParams.set("unused", "prod");
      }

      setParams(nextParams);
    },
    [location, committed, unused, setParams, results.refetch],
  );

  const onPage = useCallback(
    (nextPage: number) => {
      const next = new URLSearchParams(params);
      next.delete("line");

      if (nextPage > 0) {
        next.set("page", String(nextPage));
      }

      else {
        next.delete("page");
      }

      setParams(next);
    },
    [params, setParams],
  );

  const retry = useCallback(() => {
    void results.refetch();
  }, [results.refetch]);

  const displayedQuery = results.data?.query ?? committed;

  const displayedEditor = useMemo(
    () => editorFromParams(new URLSearchParams(displayedQuery)),
    [displayedQuery],
  );

  const terms = useMemo(() => activeTerms(displayedEditor), [displayedEditor]);

  const tokens = useMemo(
    () => submitEditor(displayedEditor).tokens,
    [displayedEditor],
  );

  const total = results.data?.page.total ?? 0;
  const page = results.data?.page.page ?? requestedPage;
  const pageCount = Math.max(1, Math.ceil(total / SEARCH_PAGE_SIZE));

  const previousPage = useCallback(() => onPage(page - 1), [onPage, page]);

  const nextPage = useCallback(() => onPage(page + 1), [onPage, page]);

  const dataReady = active && results.data !== undefined && !recovering;

  const unit =
    results.data?.page.unit === "files"
      ? (["файл", "файла", "файлов"] as const)
      : (["совпадение", "совпадения", "совпадений"] as const);

  return {
    editor,
    edit,
    commit,
    active,
    pending:
      active &&
      (recovering ||
        (results.status === "pending" && results.data === undefined)),
    fetching: active && results.isFetching,
    error: active && results.status === "error" ? results.error : null,
    retry,
    ...suggestions,
    groups: dataReady ? results.data.page.groups : NO_GROUPS,
    terms,
    tokens,
    unused: results.data?.unused ?? unused,
    openLine: pageNumber(params.get("line")),
    totalLabel: ru(
      total,
      unit[0],
      unit[1],
      unit[2],
    ),
    previousPage,
    nextPage,
    previousDisabled: page === 0 || results.isFetching,
    nextDisabled: page >= pageCount - 1 || results.isFetching,
    pageLabel: `${page + 1} / ${pageCount}`,
    hasPages: dataReady && (total > SEARCH_PAGE_SIZE || page > 0),
  };
}
