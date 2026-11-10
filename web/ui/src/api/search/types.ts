import type { FilterKind } from "@/shared/types/search";

export type Suggestion = {
  id: string;
  kind: "predicate" | FilterKind | "symbol";
  label: string;
  hint: string;
  value: string;
  filter?: FilterKind;
};

export type SearchHit = {
  world: string;
  repo: string;
  path: string;
  line: number;
  text: string;
};

export type FileGroup = {
  world: string;
  repo: string;
  path: string;
  hits: SearchHit[];
};

export type SearchPage = {
  groups: FileGroup[];
  total: number;
  page: number;
  pageSize: number;
  unit: "files" | "hits";
};

export type SuggestResult = {
  items: Suggestion[];
  emptyLabel: string;
  overflowNote: string;
  nextCursor: string | null;
};
