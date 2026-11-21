import { Blocks } from "@/shared/components/blocks";
import { HideTest } from "@/shared/components/hide-test";
import { OverflowList } from "@/shared/components/overflow-list";

import type { WorldBody } from "../types/page";
import { useQuery } from "@tanstack/react-query";
import { fetchWorldSummary } from "@/api/worlds/client";
import { QueryError } from "@/shared/components/query-error";
import { useQueryRetry } from "@/shared/hooks/use-query-retry";

export function WorldSummary({ body }: { body: WorldBody }) {
  return (
    <Blocks>
      <HideTest hidden={body.hideTest} onHidden={body.onHideTest} />

      {body.level === "repos" && (
        <span className="text-[13px] text-gray-500">
          Связи между репозиториями (всего: {body.repoCount})
        </span>
      )}

      {body.level === "repo-cycles" && (
        <span className="text-[13px] text-gray-500">
          циклов {body.cycles} — зацикливания между репозиториями
        </span>
      )}

      {body.level === "files" && <Counts body={body} kind="files" />}

      {body.level === "links" && body.declPage.label !== null && (
        <span className="text-[13px] text-gray-500">{body.declPage.label}</span>
      )}

      {body.level === "cycles" && <Counts body={body} kind="cycles" />}
    </Blocks>
  );
}

function Counts({ body, kind }: { body: WorldBody; kind: "files" | "cycles" }) {
  const query = useQuery({
    queryKey: ["slices", "world-summary", body.name, kind, body.hideTest],
    queryFn: () => fetchWorldSummary(body.name, kind, body.hideTest),
  });

  const onRetry = useQueryRetry(query);

  if (query.status === "pending")
    return <span className="text-[13px] text-gray-500">…</span>;

  if (query.status === "error")
    return <QueryError error={query.error} onRetry={onRetry} />;

  const title =
    kind === "files"
      ? `файлов: ${query.data.total}`
      : `циклов: ${query.data.inside} · между репозиториями: ${query.data.cross}`;

  return (
    <>
      <span className="text-[13px] text-gray-500">{title}</span>
      <OverflowList
        world={body.name}
        kind={kind}
        hidden={body.hideTest}
        summary={`по репозиториям (${query.data.repositories})`}
        repositories={query.data.repositories}
      />
    </>
  );
}
