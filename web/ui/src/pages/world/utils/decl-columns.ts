import type { Column } from "../types/table";

function shown(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  return String(value);
}

function snippetOf(value: string | undefined): string {
  if (value === undefined || value === "") {
    return "—";
  }

  const flat = value.replace(/\s+/g, " ").trim();

  if (flat === "") {
    return "—";
  }

  return flat;
}

export const COLUMNS: readonly Column[] = [
  {
    id: "symbol",
    header: "id",
    width: 280,
    mono: true,
    sortValue: (row) => row.symbol,
    cell: (row) => row.symbol,
    title: (row) => row.symbol,
  },
  {
    id: "snippet",
    header: "сниппет",
    width: 360,
    mono: true,
    sortValue: (row) => row.snippet ?? "",
    cell: (row) => snippetOf(row.snippet),
    title: (row) => row.snippet ?? "",
  },
  {
    id: "line",
    header: "строка",
    width: 72,
    sortValue: (row) => row.line,
    cell: (row) => String(row.line),
  },
  {
    id: "name",
    header: "имя",
    width: 160,
    sortValue: (row) => row.name,
    cell: (row) => row.name,
    title: (row) => row.name,
  },
  {
    id: "file",
    header: "файл",
    width: 240,
    mono: true,
    sortValue: (row) => row.file,
    cell: (row) => row.file,
    title: (row) => row.file,
  },
  {
    id: "kind",
    header: "вид",
    width: 110,
    sortValue: (row) => row.declKind ?? "",
    cell: (row) => shown(row.declKind),
  },
  {
    id: "signature",
    header: "сигнатура",
    width: 280,
    mono: true,
    sortValue: (row) => row.signature ?? "",
    cell: (row) => shown(row.signature),
    title: (row) => row.signature ?? "",
  },
  {
    id: "repo",
    header: "репозиторий",
    width: 120,
    sortValue: (row) => row.repo,
    cell: (row) => row.repo,
  },
  {
    id: "lineStart",
    header: "строка от",
    width: 88,
    sortValue: (row) => row.lineStart ?? -1,
    cell: (row) => shown(row.lineStart),
  },
  {
    id: "lineEnd",
    header: "строка до",
    width: 88,
    sortValue: (row) => row.lineEnd ?? -1,
    cell: (row) => shown(row.lineEnd),
  },
  {
    id: "spanStart",
    header: "span от",
    width: 88,
    sortValue: (row) => row.span_start ?? -1,
    cell: (row) => shown(row.span_start),
  },
  {
    id: "spanEnd",
    header: "span до",
    width: 88,
    sortValue: (row) => row.span_end ?? -1,
    cell: (row) => shown(row.span_end),
  },
  {
    id: "parent",
    header: "родитель",
    width: 160,
    mono: true,
    sortValue: (row) => row.parent ?? "",
    cell: (row) => shown(row.parent),
    title: (row) => row.parent ?? "",
  },
];

export const TABLE_WIDTH = COLUMNS.reduce(
  (sum, column) => sum + column.width,
  0,
);
