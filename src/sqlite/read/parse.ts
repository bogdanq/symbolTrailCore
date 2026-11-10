/** Только сырой синтаксис, снятый с тех же байтов, что сохранённый content_hash. */
import type { ParsedFile } from "../../code-index/run/parse/parse-pool.ts";
import { PARSE_CACHE_VERSION } from "../../code-index/run/parse/cache.ts";
import type { IndexDb } from "../open.ts";
import { decodeParsedFile, decodeParsedMetadata } from "../parse-codec.ts";

export function readParsedFiles(
  db: IndexDb,
  repo: string,
  options?: {
    allowStale?: boolean;
    metadataOnly?: boolean;
    files?: readonly string[];
  },
): Map<string, ParsedFile> {
  const rows = db
    .prepare(
      `
    SELECT p.file, p.payload
    FROM file_parse p
    JOIN file f ON f.repo = p.repo AND f.id = p.file
    WHERE p.repo = ? AND p.version = ?
      ${options?.allowStale ? "" : "AND p.content_hash = f.content_hash"}
      ${options?.files ? "AND p.file IN (SELECT value FROM json_each(?))" : ""}
    ORDER BY p.file
  `,
    )
    .iterate(
      repo,
      PARSE_CACHE_VERSION,
      ...(options?.files ? [JSON.stringify(options.files)] : []),
    ) as Iterable<{
    file: string;
    payload: unknown;
  }>;

  const parsed = new Map<string, ParsedFile>();

  for (const row of rows) {
    parsed.set(
      row.file,
      options?.metadataOnly
        ? decodeParsedMetadata(row.payload)
        : decodeParsedFile(row.payload),
    );
  }

  return parsed;
}
