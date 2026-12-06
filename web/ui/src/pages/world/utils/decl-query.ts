export const DECL_TABLE_PREFIX = "decl";
export const DECL_PAGE_PARAM = `${DECL_TABLE_PREFIX}Page`;
export const DECL_NAME_PARAM = "declName";

export const DECL_SORTS = new Set<string>([
  "symbol",
  "snippet",
  "line",
  "name",
  "file",
  "kind",
  "signature",
  "repo",
  "lineStart",
  "lineEnd",
  "spanStart",
  "spanEnd",
  "parent",
]);

export function withDeclName(
  params: URLSearchParams,
  name: string,
): URLSearchParams {
  const next = new URLSearchParams(params);

  if (name === "") {
    next.delete(DECL_NAME_PARAM);
  }

  else {
    next.set(DECL_NAME_PARAM, name);
  }

  if (name.trim() !== (params.get(DECL_NAME_PARAM) ?? "").trim()) {
    next.delete(DECL_PAGE_PARAM);
  }

  return next;
}
