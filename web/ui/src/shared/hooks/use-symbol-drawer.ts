import { useQuery } from "@tanstack/react-query";
import type { ChainRow } from "@/api/chain/types";
import type { NodeDetail } from "@/api/graph/types";
import type { SourceSlice } from "@/api/source/types";
import { textOf } from "@/shared/components/query-error";
import { sourceSliceOptions } from "@/shared/queries/source";

export type SymbolDrawerModel = {
  title: string;
  world: string;
  decl: ChainRow;
  fanIn: number;
  fanOut: number;
  dead: boolean;
  source: SourceSlice | undefined;
  sourcePending: boolean;
  sourceNote: string;
  onClose: () => void;
};

export function useSymbolDrawer(
  world: string,
  detail: NodeDetail | undefined,
  onClose: () => void,
): SymbolDrawerModel | null {
  const decl = detail?.decl;
  const line = decl && decl.line > 0 ? decl.line : 1;

  const source = useQuery(
    sourceSliceOptions(
      world,
      decl?.repo ?? "",
      decl?.file ?? "",
      { line },
    ),
  );

  if (!detail || !decl) return null;

  return {
    title: decl.name,
    world,
    decl,
    fanIn: detail.fanIn,
    fanOut: detail.fanOut,
    dead: detail.dead,
    source: source.data,
    sourcePending: source.isPending,
    sourceNote: source.isError ? textOf(source.error) : "",
    onClose,
  };
}
