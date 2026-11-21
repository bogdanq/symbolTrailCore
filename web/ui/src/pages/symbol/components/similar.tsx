import { fetchSimilar } from "@/api/symbols/client";
import type { SymbolSimilar, SimilarPage } from "@/api/symbols/types";
import { Pager } from "@/shared/components/pager";
import { QueryError } from "@/shared/components/query-error";
import { ScreenSkeleton } from "@/shared/components/screen-state";
import { useSlicePage } from "@/shared/hooks/use-slice-page";
import type { SymbolListBody } from "../types/page";
import { Similar } from "./lists";

export function SimilarList({ body }: { body: SymbolListBody }) {
  const { world, repo, decl } = body;

  const model = useSlicePage<SymbolSimilar, SimilarPage>(
    ["slices", "symbol-similar", world, repo, decl.file, decl.symbol],
    (page, size) =>
      fetchSimilar(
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
      <Similar
        world={world}
        repo={repo}
        similar={model.items}
        hasVector={model.data?.hasVector ?? false}
      />
      {(model.total ?? 0) > model.pageSize ? (
        <Pager {...model} total={model.total ?? 0} />
      ) : null}
    </div>
  );
}
