export const DEFAULT_PAGE_SIZE = 50;

export const MAX_PAGE_SIZE = 100;

export type PageQuery = {
  page: number;
  pageSize: number;
  sort: string | null;
  dir: "asc" | "desc";
  cursor: string | null;
};

const WHOLE = /^-?(?:0|[1-9]\d*)$/;

export function parsePageQuery(params: URLSearchParams): PageQuery {
  return {
    page: pageOf(params.get("page")),
    pageSize: pageSizeOf(params.get("pageSize")),
    sort: params.get("sort"),
    dir: dirOf(params.get("dir")),
    cursor: cursorOf(params.get("cursor")),
  };
}

function pageOf(raw: string | null): number {
  if (raw == null) {
    return 0;
  }

  const value = wholeOf(raw);

  if (value === undefined || value < 0) {
    return 0;
  }

  return value;
}

function pageSizeOf(raw: string | null): number {
  if (raw == null) {
    return DEFAULT_PAGE_SIZE;
  }

  const value = wholeOf(raw);

  if (value === undefined || value > MAX_PAGE_SIZE) {
    return MAX_PAGE_SIZE;
  }

  if (value < 1) {
    return DEFAULT_PAGE_SIZE;
  }

  return value;
}

function dirOf(raw: string | null): "asc" | "desc" {
  if (raw === "desc") {
    return "desc";
  }

  return "asc";
}

function cursorOf(raw: string | null): string | null {
  if (raw == null || raw === "") {
    return null;
  }

  return raw;
}

function wholeOf(raw: string): number | undefined {
  if (!WHOLE.test(raw)) {
    return undefined;
  }

  const value = Number(raw);

  if (!Number.isSafeInteger(value)) {
    return undefined;
  }

  return value;
}
