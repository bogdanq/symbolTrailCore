import type { FileEdgeDirection, FileEdgeRow } from "@/api/files/types";

export type EdgeName = {
  key: string;
  label: string;
  line: number | undefined;
  lineHref?: string;
  nameHref: string | null;
};

export type EdgeCardModel = {
  id: number;
  key: string;
  fileHref: string;
  fileLabel: string;
  kind: string;
  line: number | undefined;
  lineHref?: string;
  namesSource: {
    world: string;
    direction: FileEdgeDirection;
    edge: FileEdgeRow;
  };
};

export type EdgeListModel = {
  empty: boolean;
  local: readonly EdgeCardModel[];
  groups: readonly { repo: string; edges: readonly EdgeCardModel[] }[];
};

export type EdgePageModel = {
  status: "pending" | "error" | "empty" | "ready";
  error: unknown;
  onRetry: () => void;
  list: EdgeListModel;
  total: number | undefined;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
};
