import type { RepoListRow } from "../../../../../src/sqlite/types.ts";

export type RepoSlice = RepoListRow & {
  headSha: string | null;
  files: number;
  bytes: number;
  shaCount: number;
};

export type RepoTableRow = {
  name: string;
  root: string;
  pkg?: string;
  at: string;
  headSha: string | null;
  files: number;
  bytes: number;
  shaCount: number;
  fanIn: number;
};

export type RepoTableQuery = {
  page: number;
  pageSize: number;
  sort: string | null;
  dir: "asc" | "desc";
};
