import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Page } from "@/api/common/types";
import { fetchFileExports, fetchExportRefs } from "@/api/exports/client";
import type { FileExport, ExportRef } from "@/api/exports/types";
import type { FileHead } from "@/api/files/types";
import { DEFAULT_PAGE_SIZE, pageCountOf } from "@/shared/utils/pagination";
import { useQueryRetry } from "./use-query-retry";

export type ExportPageState<Row> = {
  status: "pending" | "error" | "success";
  items: readonly Row[];
  total: number | undefined;
  page: number;
  pageSize: number;
  error: unknown;
  onPage: (page: number) => void;
  onRetry: () => void;
};

export type ExportRefsState = {
  names: ExportPageState<FileExport>;
  refs: ExportPageState<ExportRef>;
  selected: string | null;
  onSelect: (name: string) => void;
  repo: string;
};

export function useExportRefs(
  world: string,
  file: Pick<FileHead, "repo" | "id"> | undefined,
): ExportRefsState {
  const repo = file?.repo ?? "";
  const id = file?.id ?? "";
  const fileKey = JSON.stringify([world, repo, id]);
  const enabled = world !== "" && repo !== "" && id !== "";

  const [pick, setPick] = useState<{ scope: string; name: string } | null>(
    null,
  );

  const selected = pick?.scope === fileKey ? pick.name : null;

  useEffect(() => setPick(null), [fileKey]);

  const onSelect = useCallback(
    (name: string) => {
      setPick((current) =>
        current?.scope === fileKey && current.name === name
          ? null
          : { scope: fileKey, name },
      );
    },
    [fileKey],
  );

  const namesKey = useMemo(
    () => ["slices", "file-exports", world, repo, id],
    [world, repo, id],
  );

  const refsKey = useMemo(
    () => ["slices", "export-refs", world, repo, id, selected],
    [world, repo, id, selected],
  );

  const names = useExportPage(
    namesKey,
    (page) =>
      fetchFileExports(
        world,
        repo,
        id,
        page,
        DEFAULT_PAGE_SIZE,
      ),
    enabled,
  );

  const refs = useExportPage(
    refsKey,
    (page) =>
      fetchExportRefs(
        world,
        repo,
        id,
        selected ?? "",
        page,
        DEFAULT_PAGE_SIZE,
      ),
    enabled && selected !== null,
  );

  return { names, refs, selected, onSelect, repo };
}

function useExportPage<Row>(
  key: readonly (string | null)[],
  read: (page: number) => Promise<Page<Row>>,
  enabled: boolean,
): ExportPageState<Row> {
  const scope = JSON.stringify(key);
  const [position, setPosition] = useState({ scope, page: 0 });
  const page = position.scope === scope ? position.page : 0;
  const client = useQueryClient();

  const query = useQuery({
    queryKey: [...key, page, DEFAULT_PAGE_SIZE],
    queryFn: () => read(page),
    enabled,
  });

  const lastPage = pageCountOf(query.data?.total ?? 0, DEFAULT_PAGE_SIZE) - 1;

  const recovering =
    query.isEnabled && query.status === "success" && page > lastPage;

  useEffect(() => {
    if (position.scope !== scope) {
      setPosition({ scope, page: 0 });

      return;
    }

    if (!recovering) return;

    void client.invalidateQueries({
      queryKey: [...key, lastPage, DEFAULT_PAGE_SIZE],
      exact: true,
      refetchType: "none",
    });

    setPosition({ scope, page: lastPage });
  }, [position.scope, scope, recovering, lastPage, key, client]);

  const onPage = useCallback(
    (next: number) => setPosition({ scope, page: next }),
    [scope],
  );

  const onRetry = useQueryRetry(query);

  return {
    status: recovering ? "pending" : query.status,
    items: query.data?.items ?? [],
    total: query.data?.total,
    page,
    pageSize: DEFAULT_PAGE_SIZE,
    error: query.error,
    onPage,
    onRetry,
  };
}
