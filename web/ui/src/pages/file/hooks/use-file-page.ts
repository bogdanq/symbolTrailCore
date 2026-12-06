import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { isNotFoundError } from "@/api/common/errors";
import { SOURCE_PAGE_SIZE } from "@/api/source/types";
import { findWorld } from "@/mocks/fixture";
import { textOf } from "@/shared/components/query-error";
import { useExportRefs } from "@/shared/hooks/export-refs";
import { useQueryRetry } from "@/shared/hooks/use-query-retry";
import { chainSliceOptions } from "@/shared/queries/chain";
import { fileRowOptions } from "@/shared/queries/files";
import { heatSliceOptions } from "@/shared/queries/heat";
import { repoRowOptions } from "@/shared/queries/repos";
import { sourceSliceOptions } from "@/shared/queries/source";
import { worldRowOptions } from "@/shared/queries/worlds";
import type { PageModel } from "@/shared/types/page";
import { fileHref, withNode } from "@/shared/utils/address";
import { fileFromHead } from "@/shared/utils/files";
import { heatOf } from "@/shared/utils/metrics";
import { nodeId, splitNodeId } from "@/shared/utils/node-id";
import { drawerFeedback } from "@/shared/utils/drawer-feedback";
import type { FilePageBody } from "../types/page";
import { crumbItems, fileMarks, readLine, withLine } from "../utils/view";
import { useGraphSlice, useNodeDetail } from "@/shared/hooks/use-graph-slice";
import { useFileEdges } from "./use-file-edges";

export function useFilePage(): PageModel<FilePageBody> {
  const params = useParams();
  const [search, setSearch] = useSearchParams();

  const worldParam = params.world ?? "";
  const repoParam = params.repo ?? "";
  const fileParam = params["*"] ?? "";
  const fixtureWorld = findWorld(worldParam);

  const node = search.get("node");
  const line = readLine(search.get("line"));
  const sourcePageSize = SOURCE_PAGE_SIZE;
  const askedPage = Number(search.get("sourcePage"));

  const sourcePage =
    search.has("sourcePage") &&
    Number.isSafeInteger(askedPage) &&
    askedPage >= 0
      ? askedPage
      : Math.floor((Math.max(1, line) - 1) / sourcePageSize);

  const sourceStart = sourcePage * sourcePageSize + 1;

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

  const pageFile = useQuery(
    fileRowOptions(
      world,
      repoParam,
      fileParam,
      repoReady && fileParam !== "",
    ),
  );

  const fileKnown = pageFile.status === "success";

  const fileHead = fileKnown ? pageFile.data : undefined;

  const file = useMemo(
    () => (fileHead ? fileFromHead(fileHead, []) : undefined),
    [fileHead],
  );

  const full = useQuery(
    sourceSliceOptions(
      world,
      repoParam,
      fileParam,
      { start: sourceStart, count: sourcePageSize },
      fileKnown,
    ),
  );

  const chain = useQuery(
    chainSliceOptions(
      world,
      repoParam,
      fileKnown,
      {
        file: fileParam,
        start: full.data?.startLine ?? sourceStart,
        end: full.data?.endLine ?? sourceStart + sourcePageSize - 1,
      },
    ),
  );

  const parts = splitNodeId(node ?? "");

  const drawerRow = useQuery(
    fileRowOptions(
      world,
      parts?.repo ?? "",
      parts?.rest ?? "",
      repoReady && parts !== null,
    ),
  );

  const drawerHead =
    drawerRow.status === "success" ? drawerRow.data : undefined;

  const drawerFile = useMemo(
    () => (drawerHead ? fileFromHead(drawerHead, []) : undefined),
    [drawerHead],
  );

  const heat = useQuery(
    heatSliceOptions(
      world,
      drawerHead?.repo ?? "",
      drawerHead?.id ?? "",
      drawerHead !== undefined,
    ),
  );

  const windowSource = useQuery(
    sourceSliceOptions(
      world,
      drawerHead?.repo ?? "",
      drawerHead?.id ?? "",
      { line: 1 },
      drawerHead !== undefined,
    ),
  );

  const exportPanel = useExportRefs(world, drawerFile);

  const graph = useGraphSlice(
    world,
    { kind: "file", repo: repoParam, file: fileParam },
    fileKnown,
  );

  const detail = useNodeDetail(
    world,
    drawerHead?.repo ?? "",
    drawerHead?.id ?? "",
    drawerHead !== undefined,
  );

  const marks = useMemo(() => {
    return fileMarks(
      chain.data ?? [],
      worldParam,
      repoParam,
      fileParam,
    );
  }, [chain.data, worldParam, repoParam, fileParam]);

  const crumbs = useMemo(() => {
    return crumbItems(
      worldParam,
      repoParam,
      fileParam,
    );
  }, [worldParam, repoParam, fileParam]);

  const edges = useFileEdges(
    worldParam,
    repoParam,
    fileParam,
    fileKnown,
  );

  const onSelect = useCallback(
    (id: string) => {
      setSearch((prev) => withNode(prev, id));
    },
    [setSearch],
  );

  const onLine = useCallback(
    (next: number) => {
      setSearch((prev) => {
        const params = withLine(prev, next);
        params.delete("sourcePage");

        return params;
      });
    },
    [setSearch],
  );

  const onSourcePage = useCallback(
    (page: number) => {
      setSearch((prev) => {
        const next = new URLSearchParams(prev);
        next.set("sourcePage", String(page));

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

  const retryDrawerRow = useQueryRetry(drawerRow);
  const retryWorldRow = useQueryRetry(worldRow);

  const retryRepoRow = useQueryRetry(repoRow);

  const retryPageFile = useQueryRetry(pageFile);

  const retryChain = useQueryRetry(chain);

  const retryFull = useQueryRetry(full);

  if (fixtureWorld?.name === "blank") {
    return { status: "empty" };
  }

  if (fixtureWorld?.name === "broken") {
    return { status: "broken", message: "схема не совпала" };
  }

  if (fixtureWorld) {
    return { status: "missing" };
  }

  if (worldParam === "") {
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

  if (fileParam === "") {
    return { status: "missing" };
  }

  if (pageFile.status === "pending") {
    return { status: "pending" };
  }

  if (pageFile.status === "error") {
    if (isNotFoundError(pageFile.error)) {
      return { status: "missing" };
    }

    return { status: "error", error: pageFile.error, onRetry: retryPageFile };
  }

  if (chain.isError) {
    return { status: "error", error: chain.error, onRetry: retryChain };
  }

  if (full.isError) {
    return { status: "error", error: full.error, onRetry: retryFull };
  }

  const slicePending =
    file !== undefined && (chain.isPending || full.isPending);

  if (slicePending) {
    return { status: "pending" };
  }

  if (!file) {
    return { status: "pending" };
  }

  if (!full.data) {
    return { status: "pending" };
  }

  return {
    status: "ready",
    body: {
      world: worldParam,
      repo: repoParam,
      file,
      importers: edges.importers,
      targets: edges.targets,
      source: full.data,
      sourcePage: Math.floor((full.data.startLine - 1) / sourcePageSize),
      sourcePageSize,
      onSourcePage,
      graph,
      home: nodeId(repoParam, file.id),
      selected: node,
      line,
      marks,
      crumbs,
      onSelect,
      onLine,
      drawerFeedback: drawerFeedback(
        parts?.rest ?? null,
        drawerRow,
        onClose,
        retryDrawerRow,
      ),
      drawer: drawerFile
        ? {
            title: drawerFile.id,
            file: drawerFile,
            openHref: fileHref(
              worldParam,
              drawerFile.repo,
              drawerFile.id,
            ),
            heat: heat.data ? heatOf(heat.data, drawerFile.id) : undefined,
            heatPending: heat.isPending,
            heatNote: heat.isError ? textOf(heat.error) : "",
            fanIn: detail.data?.fanIn ?? null,
            fanInPending: detail.isPending,
            fanInNote: detail.isError ? textOf(detail.error) : "",
            source: windowSource.data,
            sourcePending: windowSource.isPending,
            sourceNote: windowSource.isError ? textOf(windowSource.error) : "",
            exports: exportPanel,
            world,
            onOpen: onSelect,
            onClose,
          }
        : null,
    },
  };
}
