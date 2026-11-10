export type ApiErrorCode = "missingDb" | "schemaMismatch" | "ioError";

export type ApiError = {
  code: ApiErrorCode;
  message: string;
};

export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export type CursorPage<T> = {
  items: T[];
  nextCursor: string | null;
};
