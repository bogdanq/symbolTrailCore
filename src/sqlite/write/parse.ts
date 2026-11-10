/** Сохраняет сырой синтаксис изменённых файлов в той же транзакции, что и факты. */
import type { IndexDb } from "../open";
import type { RepoMaps } from "../types";
import { encodeParsedFile } from "../parse-codec.ts";
import {
  PARSE_CACHE_VERSION,
  parsedFilesOf,
} from "../../code-index/run/parse/cache.ts";

export function writeParsedFiles(
  db: IndexDb,
  repo: string,
  maps: RepoMaps,
  fileIds: readonly string[],
): void {
  const syntax = maps.syntax;
  const parsedFiles = syntax ? undefined : parsedFilesOf(maps.fileMap);

  const save = db.prepare(`
    INSERT INTO file_parse(repo, file, version, content_hash, payload)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(repo, file) DO UPDATE SET
      version = excluded.version,
      content_hash = excluded.content_hash,
      payload = excluded.payload
  `);

  for (const id of fileIds) {
    const encoded = maps.encodedSyntax?.[id];
    const parsed = syntax ? syntax[id] : parsedFiles?.get(id);

    const hash = encoded?.contentHash ?? parsed?.contentHash;

    if (!hash || !maps.fileMap[id]) continue;

    const payload = encoded
      ? Buffer.from(
          encoded.payload.buffer,
          encoded.payload.byteOffset,
          encoded.payload.byteLength,
        )
      : parsed
        ? encodeParsedFile(parsed)
        : undefined;

    if (!payload) continue;

    save.run(
      repo,
      id,
      PARSE_CACHE_VERSION,
      hash,
      payload,
    );
  }
}
