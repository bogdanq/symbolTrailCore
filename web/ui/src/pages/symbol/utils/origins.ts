import type { ChainRow } from "@/api/chain/types";
import type { CanvasNode } from "@/shared/components/graph-canvas";
import type { ChainNode } from "./chain";

type Origins = ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;

export function indexOrigins(rows: readonly ChainRow[]): Origins {
  const origins = new Map<string, Map<string, Set<string>>>();

  for (const row of rows) {
    if (
      row.originFile === null ||
      row.originSymbol === null ||
      row.originSymbol === "" ||
      (row.role !== "call" && !(row.role === "ref" && row.access === "read"))
    ) {
      continue;
    }

    const home = row.originRepo ?? row.repo;

    const homes =
      origins.get(row.originSymbol) ?? new Map<string, Set<string>>();

    const paths = homes.get(home) ?? new Set<string>();
    paths.add(row.originFile);
    homes.set(home, paths);
    origins.set(row.originSymbol, homes);
  }

  return origins;
}

export function symbolLocation(
  item: ChainNode,
  declared: boolean,
  origins: Origins,
): Pick<CanvasNode, "repo" | "file"> {
  const homes = origins.get(item.symbol);

  const home =
    item.originRepo ??
    (!declared && homes?.size === 1 ? homes.keys().next().value : undefined);

  // У внешней цели item.file может обозначать файл с местом обращения.
  if (home === undefined) {
    return declared && item.file !== "" ? { file: item.file } : {};
  }

  const paths = homes?.get(home);
  const path = paths?.size === 1 ? paths.values().next().value : undefined;

  return path === undefined || path === ""
    ? { repo: home }
    : { repo: home, file: path };
}
