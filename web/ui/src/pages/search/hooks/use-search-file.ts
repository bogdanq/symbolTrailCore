import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchSearchSource } from "@/api/search/client";
import type { FileGroup } from "@/api/search/types";
import { SOURCE_PAGE_SIZE } from "@/api/source/types";
import { hrefForHit } from "@/shared/search/query";
import type { QueryToken } from "@/shared/types/search";

export function useSearchFile(
  group: FileGroup,
  tokens: readonly QueryToken[],
  unused: boolean,
  activeLine = group.hits[0]?.line ?? 1,
) {
  const navigate = useNavigate();

  const opened =
    tokens.some(
      (token) => token.kind === "world" && token.value === group.world,
    ) &&
    tokens.some(
      (token) => token.kind === "repo" && token.value === group.repo,
    ) &&
    tokens.some((token) => token.kind === "file" && token.value === group.path);

  const pageSize = SOURCE_PAGE_SIZE;

  const scope = JSON.stringify([
    group.world,
    group.repo,
    group.path,
    activeLine,
  ]);

  const [position, setPosition] = useState({
    scope,
    page: Math.floor((Math.max(1, activeLine) - 1) / pageSize),
  });

  const page =
    position.scope === scope
      ? position.page
      : Math.floor((Math.max(1, activeLine) - 1) / pageSize);

  const onPage = useCallback(
    (next: number) => setPosition({ scope, page: next }),
    [scope],
  );

  const source = useQuery({
    queryKey: [
      "search-source",
      group.world,
      group.repo,
      group.path,
      page,
      pageSize,
    ],
    queryFn: ({ signal }) =>
      fetchSearchSource(
        group.world,
        group.repo,
        group.path,
        signal,
        page * pageSize + 1,
        pageSize,
      ),
    enabled: opened,
  });

  const onLine = useCallback(
    (line: number) => {
      navigate(
        hrefForHit(
          tokens,
          { ...group, line },
          unused,
        ),
      );
    },
    [navigate, tokens, group, unused],
  );

  const retry = useCallback(() => {
    void source.refetch();
  }, [source.refetch]);

  const lines = useMemo(
    () => group.hits.map((hit) => ({ line: hit.line, text: hit.text })),
    [group.hits],
  );

  const href = hrefForHit(
    tokens,
    { ...group, line: group.hits[0]?.line ?? 1 },
    unused,
  );

  return {
    opened,
    page: source.data
      ? Math.floor((source.data.startLine - 1) / pageSize)
      : page,
    pageSize,
    totalLines: source.data?.totalLines ?? 0,
    onPage,
    source: opened && source.status === "success" ? source.data : undefined,
    fetching: opened && source.isFetching,
    error: opened && source.status === "error" ? source.error : null,
    lines,
    href,
    onLine,
    retry,
  };
}
