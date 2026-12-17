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
  | "name_start"
  | "call_start"
  | "declKind"
  | "parent"
  | "initializedBy"
> & {
  resultBinding?: string;
  file: string;
  repo: string;
  originFile: string | null;
  originSymbol: string | null;
  originRepo: string | null;
  lineStart: number | null;
  lineEnd: number | null;
  snippet?: string;
};

export type PropertyContract = {
  repo: string;
  file: string;
  symbol: string;
  keyFile: string;
  keyName: string;
  keyLine: number;
};

const DECL_KINDS = {
  function: true,
  class: true,
  method: true,
  variable: true,
  parameter: true,
  type: true,
  "type-parameter": true,
  object: true,
} satisfies Record<NonNullable<ChainRow["declKind"]>, true>;

export function isChainRole(value: unknown): value is ChainRow["role"] {
  return (
    value === "decl" || value === "call" || value === "ref" || value === "type"
  );
}

export function isDeclKind(value: unknown): value is keyof typeof DECL_KINDS {
  return typeof value === "string" && Object.hasOwn(DECL_KINDS, value);
}

export function isChainAccess(
  value: unknown,
): value is NonNullable<ChainRow["access"]> {
  return value === "read" || value === "write";
}

export type DeclHead = ChainRow;

export type DeclPageFilters = {
  hideTest: boolean;
  name: string;
};

export type DeclPageQuery = DeclPageFilters & {
  page: number;
  pageSize: number;
  sort: string | null;
  dir: "asc" | "desc";
};
