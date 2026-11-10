import type { Fact } from "../../../../../src/code-index/fact-graph/index.ts";

export type ChainRow = Pick<
  Fact,
  | "role"
  | "name"
  | "symbol"
  | "line"
  | "access"
  | "signature"
  | "span_start"
  | "span_end"
  | "declKind"
  | "parent"
> & {
  file: string;
  repo: string;
  originFile: string | null;
  originSymbol: string | null;
  originRepo: string | null;
  lineStart: number | null;
  lineEnd: number | null;
  snippet?: string;
};

export type DeclHead = ChainRow;

export type DeclPageQuery = {
  page: number;
  pageSize: number;
  sort: string | null;
  dir: "asc" | "desc";
};
