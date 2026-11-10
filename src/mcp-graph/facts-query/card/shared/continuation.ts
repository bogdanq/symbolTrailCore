/** Переносимое продолжение адресных мест до группировки и печати. */
import { createHash } from "node:crypto";
import { z } from "zod";
import { answerView } from "../../../answer-context.ts";
import type { QuerySource } from "../../../types.ts";

const PREFIX = "page:";
const CURSOR_VERSION = 2;
const MAX_CURSOR_CHARS = 64_000;
const REPO_SUMMARY_LIMIT = 8;
const REPO_SUMMARY_CHARS = 480;
const BASE64URL = /^[A-Za-z0-9_-]*$/;
const UTF8 = new TextDecoder("utf-8", { fatal: true });

const CONTINUATION_ERRORS = {
  invalid: "Invalid continuation token",
  changed: "Changed selection",
  unsupported: "Unsupported continuation format",
} as const;

const cursorSchema = z.strictObject({
  version: z.literal(CURSOR_VERSION),
  query: z.string().regex(/^[a-f0-9]{24}$/),
  offset: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  key: z.string().optional(),
  rows: z.string().regex(/^[a-f0-9]{64}$/),
});

type Cursor = z.infer<typeof cursorSchema>;
type PageArgs = { more?: string };

export class ContinuationError extends Error {
  constructor(readonly kind: keyof typeof CONTINUATION_ERRORS) {
    super(CONTINUATION_ERRORS[kind]);
  }
}

/** Каноническая Base64url без padding и альтернативных записей тех же байтов. */
function decodeField(value: string): Buffer {
  if (!BASE64URL.test(value)) throw new ContinuationError("invalid");

  const bytes = Buffer.from(value, "base64url");

  if (bytes.toString("base64url") !== value)
    throw new ContinuationError("invalid");

  return bytes;
}

export function readContinuation(more?: string): Cursor | undefined {
  const text = more?.trim();

  if (!text?.startsWith(PREFIX)) return undefined;

  try {
    const encoded = text.slice(PREFIX.length);

    if (encoded.length > MAX_CURSOR_CHARS)
      throw new ContinuationError("invalid");

    const fields = encoded.split(".");

    if (fields[0] !== String(CURSOR_VERSION))
      throw new ContinuationError("unsupported");

    if (fields.length !== 5 || !/^(?:0|[1-9]\d*)$/.test(fields[2]!))
      throw new ContinuationError("invalid");

    const parsed = cursorSchema.safeParse({
      version: CURSOR_VERSION,
      query: decodeField(fields[1]!).toString("hex"),
      offset: Number(fields[2]),
      ...(fields[3] ? { key: UTF8.decode(decodeField(fields[3])) } : {}),
      rows: decodeField(fields[4]!).toString("hex"),
    });

    if (!parsed.success) throw new ContinuationError("invalid");

    return parsed.data;
  }

  catch (error) {
    if (error instanceof ContinuationError) throw error;

    throw new ContinuationError("invalid");
  }
}

export function validateContinuation(
  src: QuerySource,
  method: string,
  args: PageArgs,
): void {
  const cursor = readContinuation(args.more);

  if (
    cursor &&
    cursor.query !==
      answerView(
        src,
        method,
        { ...args },
      )
  ) {
    throw new ContinuationError("changed");
  }
}

function scalar(value: unknown): unknown {
  return typeof value === "number"
    ? String(value).padStart(16, "0")
    : (value ?? null);
}

function identity(value: unknown): string {
  if (!value || typeof value !== "object") return JSON.stringify(value);

  const row = value as Record<string, unknown>;

  const address = (target: unknown) => {
    if (!target || typeof target !== "object") return null;

    const point = target as Record<string, unknown>;

    return [point.repo ?? null, point.file ?? null, point.symbol ?? null];
  };

  const library =
    row.lib && typeof row.lib === "object"
      ? (row.lib as Record<string, unknown>)
      : undefined;

  return JSON.stringify([
    ...[
      "repo",
      "file",
      "line",
      "call_start",
      "name_start",
      "call_end",
      "name_end",
      "symbol",
      "role",
      "referenceKind",
      "importKind",
      "name",
      "parent",
      "access",
      "object",
      "args",
      "isNew",
      "jsxAttr",
      "text",
    ].map((key) => scalar(row[key])),
    address(row.origin),
    address(row.binding),
    library
      ? [
          library.pkg,
          library.name,
          library.signature ?? null,
          library.i ?? null,
          ...(library.version !== undefined || library.symbol !== undefined
            ? [library.version ?? null, library.symbol ?? null]
            : []),
        ]
      : null,
    ...(row.targetCandidates ? [row.targetCandidates] : []),
  ]);
}

export function orderedPlaces<T>(rows: readonly T[]): T[] {
  return rows
    .map((row) => ({ row, key: identity(row) }))
    .sort((left, right) =>
      left.key < right.key ? -1 : left.key > right.key ? 1 : 0,
    )
    .map(({ row }) => row);
}

/** Прогресс относится к префиксу выборки, а не к памяти о прочитанном агентом. */
function repoProgress<T>(
  rows: readonly T[],
  next: number,
  remaining: number,
): string {
  if (!remaining) return "";

  const repos = new Map<string, { total: number; covered: number }>();

  for (const [index, row] of rows.entries()) {
    const repo =
      row &&
      typeof row === "object" &&
      "repo" in row &&
      typeof row.repo === "string"
        ? row.repo
        : "";

    const count = repos.get(repo) ?? { total: 0, covered: 0 };
    count.total++;

    if (index < next) count.covered++;

    repos.set(repo, count);
  }

  if (repos.size < 2) return "";

  const parts: string[] = [];
  let hidden = 0;
  let hiddenRemaining = 0;

  for (const [repo, count] of repos) {
    const part = `${repo ? JSON.stringify(repo) : "(local)"} ${count.covered}/${count.total}`;

    if (
      parts.length < REPO_SUMMARY_LIMIT &&
      parts.join(", ").length + part.length <= REPO_SUMMARY_CHARS
    )
      parts.push(part);

    else {
      hidden++;
      hiddenRemaining += count.total - count.covered;
    }
  }

  if (hidden) parts.push(`+${hidden} repos (${hiddenRemaining} remaining)`);

  return ` · repos covered ${parts.join(", ")}`;
}

/** Полнота исходной карточки; продолжение одной области не описывает остальные. */
export function selectionCoverage(
  pages: readonly { remaining: number }[],
): string {
  const complete = pages.filter((page) => page.remaining === 0).length;

  const summary = `selection · ${complete === pages.length ? "complete" : "partial"} (${complete}/${pages.length} scopes complete)`;

  return summary;
}

function placesHash(rows: readonly unknown[]): string {
  const digest = createHash("sha256");

  for (const row of rows) digest.update(identity(row) + "\n");

  return digest.digest("hex");
}

/** Хвост другой области строится без повторного расходования адресного бюджета. */
export function cardContinuation(
  src: QuerySource,
  method: string,
  args: PageArgs,
  rows: readonly unknown[],
  offset: number,
  key?: string,
): string | undefined {
  if (offset >= rows.length) return undefined;

  return continuationCall(
    src,
    method,
    args,
    placesHash(rows),
    offset,
    key,
  );
}

function continuationCall(
  src: QuerySource,
  method: string,
  args: PageArgs,
  hash: string,
  offset: number,
  key?: string,
): string {
  const fields = Object.entries(args).filter(
    ([name, value]) => name !== "more" && value !== undefined,
  );

  const token: Cursor = {
    version: CURSOR_VERSION,
    query: answerView(
      src,
      method,
      { ...args },
    ),
    offset,
    ...(key === undefined ? {} : { key }),
    rows: hash,
  };

  // Позиции фиксированы: версия, запрос, смещение, область, состав выборки.
  // Пустая четвёртая позиция означает отсутствие области; Base64url не содержит точку.
  const more =
    PREFIX +
    [
      token.version,
      Buffer.from(token.query, "hex").toString("base64url"),
      token.offset,
      token.key === undefined
        ? ""
        : Buffer.from(token.key).toString("base64url"),
      Buffer.from(token.rows, "hex").toString("base64url"),
    ].join(".");

  const call = [...fields, ["more", more]]
    .map(([name, value]) => `${name}: ${JSON.stringify(value)}`)
    .join(", ");

  return `next ${method}({ ${call} })`;
}

/** Размер выборки и страницы считаются до текстовой группировки. */
export function cardSelectionSummary(
  rows: readonly unknown[],
  start: number,
  shown: number,
  key?: string,
): string {
  const next = start + shown;
  const remaining = rows.length - next;

  return `selection${key === undefined ? "" : ` ${JSON.stringify(key)}`} · total ${rows.length} · start ${start} · shown ${shown} · remaining ${remaining} · ${remaining ? "partial" : "complete"}${repoProgress(
    rows,
    next,
    remaining,
  )}`;
}

export function selectCardPage<T>(
  src: QuerySource,
  method: string,
  args: PageArgs,
  rows: readonly T[],
  limit: number,
  key?: string,
  initialOffset = 0,
) {
  validateContinuation(
    src,
    method,
    args,
  );

  const cursor = readContinuation(args.more);
  const hash = placesHash(rows);

  if (cursor && (cursor.rows !== hash || cursor.key !== key)) {
    throw new ContinuationError("changed");
  }

  const start = cursor?.offset ?? initialOffset;

  if (start > rows.length) throw new ContinuationError("invalid");

  const sites = rows.slice(start, start + limit);
  const next = start + sites.length;
  const remaining = rows.length - next;

  const page = {
    sites,
    start,
    remaining,
    notes: [] as string[],
    summary: cardSelectionSummary(
      rows,
      start,
      sites.length,
      key,
    ),
    tail: remaining
      ? continuationCall(
          src,
          method,
          args,
          hash,
          next,
          key,
        )
      : undefined,
  };

  return page;
}

/** `more` из строки карточки: `all`, файл, символ или форма. Число-смещение не читается. */

export type CardMore = { all: boolean; key?: string };

export function cardMore(more?: string): CardMore {
  const text = more?.trim();

  const cursor = readContinuation(text);

  if (cursor) return { all: true, key: cursor.key };

  if (!text) return { all: false };

  if (text === "all") return { all: true };

  return { all: false, key: text };
}

/** Скобка next. Строка сохраняет выбранное объявление anonymous или тёзки. */

function field(name: string, value: string): string {
  return `${name}: ${JSON.stringify(value)}`;
}

export function nextCallers(
  file: string,
  symbol: string,
  line: number,
  more?: string,
  repo?: string,
  withLine = false,
): string {
  const parts = [field("file", file), field("symbol", symbol)];

  if (symbol === "anonymous" || withLine) parts.push(`line: ${line}`);

  if (more) parts.push(field("more", more));

  if (repo) parts.push(field("repo", repo));

  return `next callers({ ${parts.join(", ")} })`;
}
