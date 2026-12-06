import { useQuery } from "@tanstack/react-query";
import { fetchWorldSummary } from "@/api/worlds/client";
import { Blocks } from "@/shared/components/blocks";
import { HideTest } from "@/shared/components/hide-test";
import { Input } from "@/shared/components/input";
import { OverflowList } from "@/shared/components/overflow-list";
import { QueryError } from "@/shared/components/query-error";
import { useDebouncedInput } from "@/shared/hooks/use-debounced-input";
import { useQueryRetry } from "@/shared/hooks/use-query-retry";
import { formatNumber } from "@/shared/utils/format";
import type { DeclPageModel } from "../types/decl";
import type { WorldBody } from "../types/page";

const DECL_SEARCH_LABEL = "Поиск по имени вершины";

export function WorldSummary({ body }: { body: WorldBody }) {
  return (
    <Blocks>
      <HideTest hidden={body.hideTest} onHidden={body.onHideTest} />

      {body.level === "links" && <DeclSearch model={body.declPage} />}

      {body.level === "repos" && (
        <span className="text-[13px] text-gray-500">
          Связи между репозиториями (всего: {formatNumber(body.repoCount)})
        </span>
      )}

      {body.level === "repo-cycles" && (
        <span className="text-[13px] text-gray-500">
          циклов {formatNumber(body.cycles)} — зацикливания между репозиториями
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

function DeclSearch({ model }: { model: DeclPageModel }) {
  const input = useDebouncedInput(model.nameFilter, model.onNameFilter);

  return (
    <Input
      className="max-w-sm"
      label={DECL_SEARCH_LABEL}
      placeholder={DECL_SEARCH_LABEL}
      {...input}
    />
  );
}

function Counts({ body, kind }: { body: WorldBody; kind: "files" | "cycles" }) {
  const query = useQuery({
    queryKey: ["slices", "world-summary", body.name, kind, body.hideTest],
    queryFn: () =>
      fetchWorldSummary(
        body.name,
        kind,
        body.hideTest,
      ),
  });

  const onRetry = useQueryRetry(query);

  if (query.status === "pending")
    return <span className="text-[13px] text-gray-500">…</span>;

  if (query.status === "error")
    return <QueryError error={query.error} onRetry={onRetry} />;

  const { total, inside, cross, repositories } = query.data;

  const title =
    kind === "files"
      ? `файлов: ${formatNumber(total)}`
      : `циклов: ${formatNumber(inside)} · между репозиториями: ${formatNumber(cross)}`;

  return (
    <>
      <span className="text-[13px] text-gray-500">{title}</span>
      <OverflowList
        world={body.name}
        kind={kind}
        hidden={body.hideTest}
        summary={`по репозиториям (${formatNumber(repositories)})`}
        repositories={repositories}
      />
    </>
  );
}
