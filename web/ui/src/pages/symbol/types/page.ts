import type { ChainRow } from "@/api/chain/types";
import type { Crumb } from "@/shared/components/crumbs";
import type { DrawerFeedback } from "@/shared/types/drawer";
import type { openedOnLine } from "@/shared/utils/opened";
import type { windowLines } from "@/shared/utils/window";
import type { useGraphSlice } from "@/shared/hooks/use-graph-slice";
import type { ChainNode } from "../utils/chain";

type SymbolCounts = {
  fanIn: number;
  fanOut: number;
  testCalls: number;
  callers: number;
};

export type SymbolPageBody = {
  world: string;
  repo: string;
  decl: ChainRow;
  graph: ReturnType<typeof useGraphSlice>;
  home: string;
  selected: string | null;
  onSelect: (id: string) => void;
  drawerFeedback: DrawerFeedback | null;
  counts: SymbolCounts;
  crumbs: readonly Crumb[];
  source: {
    line: number;
    pending: boolean;
    available: boolean;
    note: string;
    lines: ReturnType<typeof windowLines>;
    opened: ReturnType<typeof openedOnLine>;
  };
  drawer: {
    title: string;
    row: ChainNode;
    href: string;
    onClose: () => void;
  } | null;
};

export type SymbolTab = "places" | "commits" | "similar";

export type SymbolListBody = Pick<SymbolPageBody, "world" | "repo" | "decl">;
