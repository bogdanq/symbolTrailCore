import type { ApiError } from "@/api/common/types";

export type RepoCount = { repo: string; count: number };

export type WorldSummary = {
  total: number;
  repositories: number;
  inside: number;
  cross: number;
};

export type WorldCatalogRow = {
  name: string;
  dbPath: string;
  bytes: number | null;
  at: string | null;
  repoCount: number | null;
  fileCount: number | null;
  error: ApiError | null;
};

export type WorldCatalogQuery = {
  page: number;
  pageSize: number;
  sort: string | null;
  dir: "asc" | "desc";
};
