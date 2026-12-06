import { Button } from "@base-ui/react/button";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchCommits, fetchCommitIssues } from "@/api/symbols/client";
import type { SymbolCommit } from "@/api/symbols/types";
import { Pager } from "@/shared/components/pager";
import { QueryError } from "@/shared/components/query-error";
import { ScreenSkeleton } from "@/shared/components/screen-state";
import { surface } from "@/shared/constants/surface";
import { useSlicePage } from "@/shared/hooks/use-slice-page";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";
import type { SymbolListBody } from "../types/page";

export function CommitPage({ body }: { body: SymbolListBody }) {
  const { world, repo, decl } = body;

  const model = useSlicePage<SymbolCommit>(
    ["slices", "symbol-commits", world, repo, decl.file, decl.symbol],
    (page, size) =>
      fetchCommits(
        world,
        repo,
        decl.file,
        decl.symbol,
        page,
        size,
      ),
  );

  if (model.status === "pending") return <ScreenSkeleton />;

  if (model.status === "error")
    return <QueryError error={model.error} onRetry={model.onRetry} />;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-gray-500">
        коммитов: {formatNumber(model.total)}
      </p>
      <Commits commits={model.items} world={world} repo={repo} />
      <Pager {...model} total={model.total ?? 0} />
    </div>
  );
}

function CommitIssues({
  world,
  repo,
  commit,
}: {
  world: string;
  repo: string;
  commit: SymbolCommit;
}) {
  const query = useInfiniteQuery({
    queryKey: [
      "slices",
      "commit-issues",
      world,
      repo,
      commit.sha,
      commit.issues,
      commit.nextCursor,
    ],
    initialPageParam: commit.nextCursor,
    queryFn: ({ pageParam }) =>
      fetchCommitIssues(
        world,
        repo,
        commit.sha,
        pageParam ?? "",
      ),
    getNextPageParam: (last) => last.nextCursor,
    enabled: false,
  });

  const issues = [
    ...new Set([
      ...commit.issues,
      ...(query.data?.pages.flatMap((page) => page.items) ?? []),
    ]),
  ];

  const cursor = query.data ? query.hasNextPage : commit.nextCursor !== null;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {issues.map((issue) => (
        <span key={issue} className={surface.badge}>
          {issue}
        </span>
      ))}
      {query.isError ? (
        <QueryError
          error={query.error}
          onRetry={() => {
            void query.fetchNextPage();
          }}
        />
      ) : null}

      {cursor ? (
        <Button
          className={surface.control}
          disabled={query.isFetching}
          onClick={() => {
            void query.fetchNextPage();
          }}
        >
          {query.isFetching ? "…" : "показать ещё задачи"}
        </Button>
      ) : null}
    </div>
  );
}

type CommitsProps = {
  commits: readonly SymbolCommit[];
  world: string;
  repo: string;
};

function CopySha({ sha }: { sha: string }) {
  const [note, setNote] = useState("");

  return (
    <>
      <Button
        type="button"
        className={cn(surface.control, "shrink-0")}
        onClick={() => {
          setNote("");

          navigator.clipboard.writeText(sha).catch(() => {
            setNote("не скопировалось");
          });
        }}
      >
        копировать sha
      </Button>

      {note !== "" ? (
        <span className="text-[13px] text-gray-900">{note}</span>
      ) : null}
    </>
  );
}

function Commits({ commits, world, repo }: CommitsProps) {
  if (commits.length === 0) {
    return <p className="text-[13px] text-gray-500">нет</p>;
  }

  return (
    <ul className="flex flex-col">
      {commits.map((commit) => (
        <li
          key={commit.sha}
          className="flex flex-col gap-1 border-b border-gray-200 py-2 last:border-b-0"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[13px] text-gray-900">
              {commit.sha}
            </span>
            <span className="text-[13px] text-gray-900">{commit.author}</span>
            <span className="text-[13px] text-gray-500">{commit.at}</span>
            <CopySha sha={commit.sha} />
          </div>
          <p className="text-[13px] text-gray-900">{commit.message}</p>
          <CommitIssues world={world} repo={repo} commit={commit} />
        </li>
      ))}
    </ul>
  );
}
