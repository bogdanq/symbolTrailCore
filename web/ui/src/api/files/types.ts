import type { Node } from "../../../../../src/code-index/file-graph/types.ts";

export type FileSlice = Node & {
  repo: string;
  size: number | null;
};

export type FileHead = Omit<FileSlice, "out" | "in" | "exports">;

export type FileTableRow = {
  repo: string;
  id: string;
  tag?: "test";
  inCount: number;
  outCount: number;
  prod: number;
  test: number;
};

export type FileTableQuery = {
  page: number;
  pageSize: number;
  sort: string | null;
  dir: "asc" | "desc";
  hideTest: boolean;
  repo: string | null;
  prefix: string;
};

export type FileEdgeDirection = "in" | "out";

export type FileNameRow = {
  edgeId: number;
  ord: number;
  name: string;
  targetRepo: string;
  targetFile: string;
  kind: "import" | "reexport";
};

export type FileEdgeName = {
  ord: number;
  name: string;
  line: number | null;
  declaration: { file: string; line: number } | null;
};

export type FileEdgeRow = {
  id: number;
  fromRepo: string;
  fromFile: string;
  toRepo: string;
  toFile: string;
  kind: "import" | "reexport";
  line: number | null;
  names: FileEdgeName[];
  namesTotal: number;
  namesCursor: string | null;
};

export type FileEdgeQuery = {
  repo: string;
  file: string;
  direction: FileEdgeDirection;
  page: number;
  pageSize: number;
};
