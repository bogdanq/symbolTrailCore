/** Метаданные записи относятся к проверенным байтам compute, а не к будущему состоянию диска. */
import fs from "node:fs";
import { createHash } from "node:crypto";
import { parsedFilesOf } from "../parse/cache.ts";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { Node } from "../../file-graph/types.ts";
import { capturedSource } from "../input/captured-sources.ts";
import {
  readFileContentHash,
  type IndexDb,
  type RepoSourceSnapshot,
} from "../../../sqlite/store.ts";

function captureFile(file: string, expected: string | null | undefined) {
  const source = capturedSource(file);

  if (source) {
    if (expected != null && expected !== source.hash)
      throw new Error(`Source changed before preparing publication: ${file}`);

    return {
      bytes: Buffer.from(
        source.bytes.buffer,
        source.bytes.byteOffset,
        source.bytes.byteLength,
      ),
      version: {
        contentHash: source.hash,
        size: source.bytes.length,
        mtimeNs: source.mtimeNs,
      },
    };
  }

  const before = fs.statSync(file, { bigint: true });
  const bytes = fs.readFileSync(file);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const after = fs.statSync(file, { bigint: true });

  if (
    (expected != null && expected !== hash) ||
    before.dev !== after.dev ||
    before.ino !== after.ino ||
    before.size !== after.size ||
    before.mtimeNs !== after.mtimeNs ||
    before.ctimeNs !== after.ctimeNs ||
    after.size !== BigInt(bytes.length)
  )
    throw new Error(`Source changed before preparing publication: ${file}`);

  return {
    bytes,
    version: {
      contentHash: hash,
      size: bytes.length,
      mtimeNs: after.mtimeNs.toString(),
    },
  };
}

/** Текст для chunk и метаданные берутся из одного чтения, без удержания полных исходников. */
export function publicationSources(
  snapshot: RootSnapshot,
  headSha: string | null,
  db: IndexDb,
): {
  source: RepoSourceSnapshot;
  readSource(file: Node): string;
  captureStamps(ids: readonly string[]): void;
} {
  const files: RepoSourceSnapshot["files"] = {};

  function capture(node: Node) {
    const captured = captureFile(
      node.absPath,
      parsedFilesOf(snapshot.fileMap)?.get(node.id)?.contentHash ??
        readFileContentHash(
          db,
          snapshot.name,
          node.id,
        ),
    );

    files[node.id] = captured.version;

    return captured.bytes;
  }

  return {
    source: { headSha, files },
    readSource: (node) => capture(node).toString("utf8"),
    captureStamps(ids) {
      for (const id of ids) {
        const node = snapshot.fileMap[id];

        if (node && !files[id]) capture(node);
      }
    },
  };
}
