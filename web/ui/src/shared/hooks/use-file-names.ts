import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { fetchFileNames } from "@/api/files/client";
import { DEFAULT_PAGE_SIZE, pageCountOf } from "@/shared/utils/pagination";
import { useQueryRetry } from "./use-query-retry";

export function useFileNames(world: string, repo: string, file: string) {
  const [page, setPage] = useState(0);
  const client = useQueryClient();

  const query = useQuery({
    queryKey: [
      "slices",
      "file-names",
      world,
      repo,
      file,
      page,
      DEFAULT_PAGE_SIZE,
    ],
    queryFn: () =>
      fetchFileNames(
        world,
        repo,
        file,
        page,
        DEFAULT_PAGE_SIZE,
      ),
    enabled: world !== "" && repo !== "" && file !== "",
  });

  const lastPage = pageCountOf(query.data?.total ?? 0, DEFAULT_PAGE_SIZE) - 1;
  const recovering = query.status === "success" && page > lastPage;

  useEffect(() => {
    if (!recovering) return;

    void client.invalidateQueries({
      queryKey: [
        "slices",
        "file-names",
        world,
        repo,
        file,
        lastPage,
        DEFAULT_PAGE_SIZE,
      ],
      exact: true,
      refetchType: "none",
    });

    setPage(lastPage);
  }, [recovering, lastPage, client, world, repo, file]);

  const onRetry = useQueryRetry(query);

  return { query, page, onPage: setPage, onRetry, recovering };
}
