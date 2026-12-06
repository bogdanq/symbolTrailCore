import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { isNotFoundError } from "@/api/common/errors";
import { findWorld } from "@/mocks/fixture";
import { textOf } from "@/shared/components/query-error";
import { useExportRefs } from "@/shared/hooks/export-refs";
import { useQueryRetry } from "@/shared/hooks/use-query-retry";
import { useRemoteTable } from "@/shared/hooks/use-remote-table";
import { useTableParams } from "@/shared/hooks/use-table-params";
import { fileRowOptions, fileTableOptions } from "@/shared/queries/files";
import { heatSliceOptions } from "@/shared/queries/heat";
import { repoTableOptions } from "@/shared/queries/repos";
import { sourceSliceOptions } from "@/shared/queries/source";
import { worldRowOptions } from "@/shared/queries/worlds";
import type { PageModel } from "@/shared/types/page";
import { fileHref, withNode, withTest } from "@/shared/utils/address";
import { fileFromHead } from "@/shared/utils/files";
import { heatOf } from "@/shared/utils/metrics";
import { splitNodeId } from "@/shared/utils/node-id";
import { drawerFeedback } from "@/shared/utils/drawer-feedback";
import { DEFAULT_PAGE_SIZE } from "@/shared/utils/pagination";
import type { WorldBody, WorldCanvas } from "../types/page";
import { DECL_PAGE_PARAM } from "../utils/decl-query";
import { readLevel, withLevel } from "../utils/level";
import type { WorldLevel } from "../utils/level";
import { REPO_SORTS, FILE_SORTS } from "../utils/table-query";
import { useGraphSlice, useNodeDetail } from "@/shared/hooks/use-graph-slice";
import { useDeclPage } from "./use-decl-page";

export function useWorldPage(): PageModel<WorldBody> {
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const name = decodeURIComponent(params.world ?? "");

  const fixtureWorld = findWorld(name);
  const level = readLevel(search.get("level"));
  const node = search.get("node");
  const hideTest = search.get("test") === "0";
  const worldRow = useQuery(worldRowOptions(name));

  const healthy =
    fixtureWorld === undefined &&
    worldRow.status === "success" &&
    worldRow.data.error === null;

  const world = healthy ? name : "";

  const view = useGraphSlice(
    world,
    {
      kind:
        level === "files"
          ? "world-files"
          : level === "cycles"
            ? "world-cycles"
            : level === "repo-cycles"
              ? "world-repo-cycles"
              : "world-repos",
      hideTest,
    },
    healthy && level !== "links",
  );

  const repoParams = useTableParams({
    prefix: "repo",
    sorts: REPO_SORTS,
    defaultSort: "name",
  });

  const fileParams = useTableParams({
    prefix: "file",
    sorts: FILE_SORTS,
    defaultSort: "path",
  });

  const repoTableOn =
    healthy &&
    (level === "repos" || level === "repo-cycles" || level === "cycles");

  const repoTable = useQuery(
    repoTableOptions(
      name,
      {
        page: repoParams.page,
        pageSize: DEFAULT_PAGE_SIZE,
        sort: repoParams.sort,
        dir: repoParams.dir,
      },
      repoTableOn,
    ),
  );

  const fileTable = useQuery(
    fileTableOptions(
      name,
      {
        page: fileParams.page,
        pageSize: DEFAULT_PAGE_SIZE,
        sort: fileParams.sort,
        dir: fileParams.dir,
        hideTest,
        repo: null,
        prefix: "",
      },
      healthy && level === "files",
    ),
  );

  const nodeParts = splitNodeId(node ?? "");

  const fileNode =
    (level === "files" || level === "cycles") && nodeParts !== null
      ? nodeParts
      : null;

  const fileRow = useQuery(
    fileRowOptions(
      world,
      fileNode?.repo ?? "",
      fileNode?.rest ?? "",
      healthy && fileNode !== null,
    ),
  );

  const fileHead = fileRow.status === "success" ? fileRow.data : undefined;

  const fileMatch = useMemo(
    () => (fileHead ? fileFromHead(fileHead, []) : undefined),
    [fileHead],
  );

  const heat = useQuery(
    heatSliceOptions(
      world,
      fileHead?.repo ?? "",
      fileHead?.id ?? "",
      fileHead !== undefined,
    ),
  );

  const detail = useNodeDetail(
    world,
    fileHead?.repo ?? "",
    fileHead?.id ?? "",
    fileHead !== undefined,
  );

  const source = useQuery(
    sourceSliceOptions(
      world,
      fileHead?.repo ?? "",
      fileHead?.id ?? "",
      { line: 1 },
      fileHead !== undefined,
    ),
  );

  const declPage = useDeclPage(world, healthy && level === "links");
  const exportPanel = useExportRefs(world, fileMatch);

  const onSelect = useCallback(
    (id: string) => {
      setSearch((prev) => withNode(prev, id));
    },
    [setSearch],
  );

  const onLevel = useCallback(
    (next: WorldLevel) => {
      setSearch((prev) => withLevel(prev, next));
    },
    [setSearch],
  );

  const onHideTest = useCallback(
    (hidden: boolean) => {
      setSearch((prev) => {
        const next = withTest(prev, hidden);
        next.delete("filePage");
        next.delete(DECL_PAGE_PARAM);

        return next;
      });
    },
    [setSearch],
  );

  const onClose = useCallback(() => {
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("node");

      return next;
    });
  }, [setSearch]);

  const retryFileRow = useQueryRetry(fileRow);

  const repoTableModel = useRemoteTable(
    repoTable,
    {
      sort: { id: repoParams.sort, dir: repoParams.dir },
      selected: node,
      onPage: repoParams.onPage,
      onSort: repoParams.onSort,
      onActivate: onSelect,
    },
    "repoPage",
  );

  const fileTableModel = useRemoteTable(
    fileTable,
    {
      sort: { id: fileParams.sort, dir: fileParams.dir },
      selected: node,
      onPage: fileParams.onPage,
      onSort: fileParams.onSort,
      onActivate: onSelect,
    },
    "filePage",
  );

  const retryWorldRow = useQueryRetry(worldRow);

  if (fixtureWorld?.name === "blank") {
    return { status: "empty" };
  }

  if (fixtureWorld?.name === "broken") {
    return {
      status: "broken",
      message: fixtureWorld.error ?? "схема не совпала",
    };
  }

  if (fixtureWorld) {
    return { status: "missing" };
  }

  if (name === "") {
    return { status: "missing" };
  }

  if (worldRow.status === "pending") {
    return { status: "pending" };
  }

  if (worldRow.status === "error") {
    if (isNotFoundError(worldRow.error)) {
      return { status: "missing" };
    }

    return { status: "error", error: worldRow.error, onRetry: retryWorldRow };
  }

  const row = worldRow.data;

  if (row.error) {
    return { status: "error", error: row.error, onRetry: retryWorldRow };
  }

  if (row.repoCount === 0) return { status: "empty" };

  const canvas: WorldCanvas =
    view.status === "pending" && view.nodes.length === 0
      ? { status: "pending" }
      : view.status === "error" && view.nodes.length === 0
        ? { status: "error", error: view.error, onRetry: view.onRetry }
        : (level === "cycles" || level === "repo-cycles") &&
            view.totalNodes === 0
          ? { status: "empty", text: "циклов нет" }
          : {
              status: "graph",
              layout: view.layout,
              nodes: view.nodes,
              edges: view.edges,
              selected: node,
              onSelect,
            };

  return {
    status: "ready",
    body: {
      name,
      level,
      hideTest,
      onLevel,
      onHideTest,
      repoCount: row.repoCount ?? 0,
      cycles: view.cycles,
      declPage,
      canvas,
      repoTable: repoTableOn ? repoTableModel : null,
      fileTable: level === "files" ? fileTableModel : null,
      drawerFeedback: drawerFeedback(
        fileNode?.rest ?? null,
        fileRow,
        onClose,
        retryFileRow,
      ),
      fileDrawer: fileMatch
        ? {
            title: fileMatch.id,
            file: fileMatch,
            openHref: fileHref(
              name,
              fileMatch.repo,
              fileMatch.id,
            ),
            heat: heat.data ? heatOf(heat.data, fileMatch.id) : undefined,
            heatPending: heat.isPending,
            heatNote: heat.isError ? textOf(heat.error) : "",
            fanIn: detail.data?.fanIn ?? null,
            fanInPending: detail.isPending,
            fanInNote: detail.isError ? textOf(detail.error) : "",
            source: source.data,
            sourcePending: source.isPending,
            sourceNote: source.isError ? textOf(source.error) : "",
            exports: exportPanel,
            world,
            onOpen: onSelect,
            onClose,
          }
        : null,
    },
  };
}
