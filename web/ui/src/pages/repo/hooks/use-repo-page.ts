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
import { fileTableOptions } from "@/shared/queries/files";
import { repoRowOptions } from "@/shared/queries/repos";
import { sourceSliceOptions } from "@/shared/queries/source";
import { worldRowOptions } from "@/shared/queries/worlds";
import { fileHref, withNode, withTest } from "@/shared/utils/address";
import { fileFromHead } from "@/shared/utils/files";
import { splitNodeId } from "@/shared/utils/node-id";
import { drawerFeedback } from "@/shared/utils/drawer-feedback";
import { DEFAULT_PAGE_SIZE } from "@/shared/utils/pagination";
import type { RepoPageModel } from "../types/page";
import {
  readView,
  repoCrumbs,
  unusedProdHref,
  withPrefix,
  withView,
} from "../utils/address";
import type { RepoView } from "../utils/address";
import { FILE_SORTS } from "../utils/file-query";
import { canvasModel } from "../utils/page-model";
import { canvasCount } from "../utils/repo-view";
import { useGraphSlice, useNodeDetail } from "@/shared/hooks/use-graph-slice";
import { useDirectoryDrawer } from "./use-directory-drawer";

export function useRepoPage(): RepoPageModel {
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const worldParam = decodeURIComponent(params.world ?? "");
  const repoParam = decodeURIComponent(params.repo ?? "");
  const fixtureWorld = findWorld(worldParam);
  const view = readView(search.get("view"));
  const prefix = search.get("prefix") ?? "";
  const node = search.get("node");
  const hideTest = search.get("test") === "0";
  const worldRow = useQuery(worldRowOptions(worldParam));

  const healthy =
    fixtureWorld === undefined &&
    worldRow.status === "success" &&
    worldRow.data.error === null;

  const world = healthy ? worldParam : "";

  const repoRow = useQuery(
    repoRowOptions(
      world,
      repoParam,
      healthy,
    ),
  );

  const repoReady = healthy && repoRow.status === "success";

  const graph = useGraphSlice(
    world,
    { kind: `repo-${view}`, repo: repoParam, prefix, hideTest },
    repoReady,
  );

  const parts = splitNodeId(node ?? "");

  const detail = useNodeDetail(
    world,
    parts?.repo ?? repoParam,
    parts?.rest ?? "",
    repoReady && parts !== null,
    prefix,
  );

  const symbolScan = {
    decl: detail.data?.decl ?? undefined,
    fanIn: detail.data?.fanIn ?? 0,
    fanOut: detail.data?.fanOut ?? 0,
    dead: detail.data?.dead ?? false,
  };

  const selectionReady = repoReady && detail.status === "success";
  const directory = detail.data?.directory ?? null;
  const fileRow = detail;
  const fileHead = detail.data?.file ?? undefined;

  const fileMatch = useMemo(
    () => (fileHead ? fileFromHead(fileHead, []) : undefined),
    [fileHead],
  );

  const sourceFile = fileHead?.id ?? symbolScan.decl?.file ?? "";
  const sourceLine = fileHead !== undefined ? 1 : (symbolScan.decl?.line ?? 0);

  const source = useQuery(
    sourceSliceOptions(
      world,
      fileHead?.repo ?? symbolScan.decl?.repo ?? "",
      sourceFile,
      { line: sourceLine > 0 ? sourceLine : 1 },
      sourceFile !== "",
    ),
  );

  const exportPanel = useExportRefs(world, fileMatch);

  const fileParams = useTableParams({
    prefix: "file",
    sorts: FILE_SORTS,
    defaultSort: "path",
  });

  const fileTable = useQuery(
    fileTableOptions(
      world,
      {
        page: fileParams.page,
        pageSize: DEFAULT_PAGE_SIZE,
        sort: fileParams.sort,
        dir: fileParams.dir,
        hideTest,
        repo: repoParam,
        prefix,
      },
      repoReady,
    ),
  );

  const points = graph.heat;

  const onView = useCallback(
    (next: RepoView) => {
      setSearch((prev) => withView(prev, next));
    },
    [setSearch],
  );

  const onPrefix = useCallback(
    (value: string) => {
      setSearch((prev) => {
        const next = withPrefix(prev, value);
        next.delete("filePage");

        return next;
      });
    },
    [setSearch],
  );

  const onHideTest = useCallback(
    (hidden: boolean) => {
      setSearch((prev) => {
        const next = withTest(prev, hidden);
        next.delete("filePage");
        next.delete("directoryPage");

        return next;
      });
    },
    [setSearch],
  );

  const onSelect = useCallback(
    (id: string) => {
      setSearch((prev) => {
        const next = withNode(prev, id);
        next.delete("directoryPage");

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

  const directoryDrawer = useDirectoryDrawer(
    world,
    directory,
    selectionReady,
    onSelect,
    onClose,
  );

  const retryWorldRow = useQueryRetry(worldRow);
  const retryRepoRow = useQueryRetry(repoRow);
  const retryFileRow = useQueryRetry(fileRow);

  const retrySlice = graph.onRetry;

  const table = useRemoteTable(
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

  if (fixtureWorld?.name === "blank") {
    return { status: "empty" };
  }

  if (fixtureWorld?.name === "broken") {
    return { status: "broken", message: "схема не совпала" };
  }

  if (fixtureWorld || worldParam === "") {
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

  if (worldRow.data.error) {
    return {
      status: "error",
      error: worldRow.data.error,
      onRetry: retryWorldRow,
    };
  }

  if (repoParam === "") {
    return { status: "missing" };
  }

  if (repoRow.status === "pending") {
    return { status: "pending" };
  }

  if (repoRow.status === "error") {
    if (isNotFoundError(repoRow.error)) {
      return { status: "missing" };
    }

    return { status: "error", error: repoRow.error, onRetry: retryRepoRow };
  }

  const sliceError =
    graph.status === "error" && graph.nodes.length === 0 ? graph.error : null;

  const waiting = graph.status === "pending" && graph.nodes.length === 0;
  const ready = sliceError === null && !waiting;
  const count = graph.totalNodes;
  const cycles = graph.cycles;
  const sourceNote = source.isError ? textOf(source.error) : "";
  const heatNote = detail.isError ? textOf(detail.error) : "";
  const fanInNote = heatNote;

  const canvas = {
    ...canvasModel(
      sliceError,
      waiting,
      count === 0,
      view,
      graph,
      points,
      node,
      onSelect,
      retrySlice,
    ),
  };

  return {
    status: "ready",
    body: {
      crumbs: repoCrumbs(
        worldParam,
        repoParam,
        prefix,
        search,
      ),
      view,
      prefix,
      hideTest,
      world: worldParam,
      repo: repoParam,
      deadHref: unusedProdHref(worldParam, repoParam),
      onView,
      onPrefix,
      onHideTest,
      label: ready
        ? canvasCount(
            view,
            count,
            cycles,
          )
        : null,
      canvas,
      table,
      drawerFeedback: drawerFeedback(
        repoReady ? (parts?.rest ?? null) : null,
        fileRow,
        onClose,
        retryFileRow,
        fileMatch !== undefined ||
          symbolScan.decl !== undefined ||
          directory !== null,
      ),
      fileDrawer: fileMatch
        ? {
            title: fileMatch.id,
            file: fileMatch,
            openHref: fileHref(
              worldParam,
              fileMatch.repo,
              fileMatch.id,
            ),
            heat: detail.data?.heat ?? undefined,
            heatPending: detail.isPending,
            heatNote,
            fanIn: detail.data?.fanIn ?? null,
            fanInPending: detail.isPending,
            fanInNote,
            source: source.data,
            sourcePending: source.isPending,
            sourceNote,
            exports: exportPanel,
            world,
            onOpen: onSelect,
            onClose,
          }
        : null,
      directoryDrawer,
      symbolDrawer: symbolScan.decl
        ? {
            title: symbolScan.decl.name,
            world: worldParam,
            scan: symbolScan,
            source: source.data,
            sourcePending: source.isPending,
            sourceNote,
            onClose,
          }
        : null,
    },
  };
}
