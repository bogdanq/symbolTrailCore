import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { isNotFoundError } from "@/api/common/errors";
import { findWorld } from "@/mocks/fixture";
import { textOf } from "@/shared/components/query-error";
import { useQueryRetry } from "@/shared/hooks/use-query-retry";
import { declHeadOptions } from "@/shared/queries/chain";
import { repoRowOptions } from "@/shared/queries/repos";
import { sourceSliceOptions } from "@/shared/queries/source";
import { worldRowOptions } from "@/shared/queries/worlds";
import type { PageModel } from "@/shared/types/page";
import { symbolHref, withNode } from "@/shared/utils/address";
import { nodeId, splitNodeId } from "@/shared/utils/node-id";
import { drawerFeedback } from "@/shared/utils/drawer-feedback";
import { openedOnLine } from "@/shared/utils/opened";
import { windowLines } from "@/shared/utils/window";
import type { SymbolPageBody } from "../types/page";
import { useGraphSlice, useNodeDetail } from "@/shared/hooks/use-graph-slice";

export function useSymbolPage(): PageModel<SymbolPageBody> {
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const worldParam = decodeURIComponent(params.world ?? "");
  const repoParam = decodeURIComponent(params.repo ?? "");
  const fileParam = search.get("file") ?? "";
  const symbolParam = search.get("symbol") ?? "";
  const node = search.get("node");
  const fixtureWorld = findWorld(worldParam);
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
  const asked = fileParam !== "" && symbolParam !== "";

  const declRow = useQuery(
    declHeadOptions(
      world,
      repoParam,
      fileParam,
      symbolParam,
      repoReady && asked,
    ),
  );

  const decl = declRow.status === "success" ? declRow.data : undefined;
  const requestedLine = Number(search.get("line"));

  const sourceLine =
    Number.isSafeInteger(requestedLine) && requestedLine > 0
      ? requestedLine
      : decl && decl.line > 0
        ? decl.line
        : 1;

  const graph = useGraphSlice(
    world,
    { kind: "symbol", repo: repoParam, file: fileParam, symbol: symbolParam },
    decl !== undefined,
  );

  const detail = useNodeDetail(
    world,
    repoParam,
    symbolParam,
    decl !== undefined,
  );

  const counts = detail.data ?? {
    fanIn: 0,
    fanOut: 0,
    testCalls: 0,
    callers: 0,
  };

  const pickedParts = splitNodeId(node ?? "");

  const pickedDetail = useNodeDetail(
    world,
    pickedParts?.repo ?? "",
    pickedParts?.rest ?? "",
    pickedParts !== null,
  );

  const pickedDecl = pickedDetail.data?.decl;

  const picked = pickedDecl
    ? {
        symbol: pickedDecl.symbol,
        file: pickedDecl.file,
        line: pickedDecl.line,
        role: pickedDecl.role === "type" ? ("ref" as const) : pickedDecl.role,
        depth: graph.nodes.find((item) => item.id === node)?.depth ?? 0,
        originRepo: pickedDecl.originRepo,
      }
    : undefined;

  const source = useQuery(
    sourceSliceOptions(
      world,
      repoParam,
      decl?.file ?? "",
      { line: sourceLine },
      decl !== undefined,
    ),
  );

  const sourceView = useMemo(() => {
    const lines = source.data ? windowLines(source.data) : [];
    const text = lines.find((row) => row.line === sourceLine)?.text ?? "";

    return { lines, opened: openedOnLine(text, decl?.name ?? "") };
  }, [source.data, sourceLine, decl?.name]);

  const repoHref = `/w/${encodeURIComponent(worldParam)}/r/${encodeURIComponent(repoParam)}`;

  const onSelect = useCallback(
    (id: string) => {
      setSearch((prev) => withNode(prev, id));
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

  const retryWorldRow = useQueryRetry(worldRow);

  const retryRepoRow = useQueryRetry(repoRow);

  const retryDeclRow = useQueryRetry(declRow);

  const retryDetail = useQueryRetry(detail);
  const retryPicked = useQueryRetry(pickedDetail);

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

  if (!asked) {
    return { status: "empty" };
  }

  if (declRow.status === "pending") {
    return { status: "pending" };
  }

  if (declRow.status === "error") {
    if (isNotFoundError(declRow.error)) {
      return { status: "missing" };
    }

    return { status: "error", error: declRow.error, onRetry: retryDeclRow };
  }

  if (!decl) {
    return { status: "pending" };
  }

  if (detail.status === "pending") return { status: "pending" };

  if (detail.status === "error")
    return { status: "error", error: detail.error, onRetry: retryDetail };

  const pageHref = symbolHref(
    worldParam,
    repoParam,
    decl.file,
    decl.symbol,
    sourceLine,
  );

  const sourceNote = source.isError ? textOf(source.error) : "";

  return {
    status: "ready",
    body: {
      world: worldParam,
      repo: repoParam,
      decl,
      graph,
      home: nodeId(repoParam, decl.symbol),
      selected: node,
      onSelect,
      drawerFeedback: drawerFeedback(
        pickedParts?.rest ?? null,
        pickedDetail,
        onClose,
        retryPicked,
        picked !== undefined,
      ),
      counts,
      crumbs: [
        { label: worldParam, to: `/w/${encodeURIComponent(worldParam)}` },
        { label: repoParam, to: repoHref, kind: "repo" },
        { label: decl.name, to: pageHref, kind: "code" },
      ],
      source: {
        line: sourceLine,
        pending: source.isPending,
        available: source.data !== undefined,
        note: sourceNote,
        lines: sourceView.lines,
        opened: sourceView.opened,
      },
      drawer: picked
        ? {
            title: pickedDecl?.name ?? picked.symbol,
            row: picked,
            href: symbolHref(
              worldParam,
              repoParam,
              picked.file,
              picked.symbol,
              picked.line,
            ),
            onClose,
          }
        : null,
    },
  };
}
