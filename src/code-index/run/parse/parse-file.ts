/** Чтение, хеш и синтаксический разбор файла для основного потока и воркера. */
import * as fs from "fs";
import { createHash } from "node:crypto";
import { emptyDraft, parseModule, type ModuleParse } from "../../lang/index.ts";
import { capturedSource } from "../input/captured-sources.ts";
import {
  sourceReferences,
  type SourceReferences,
} from "../../ts-runtime/source-references.ts";

export type ParseSource = { bytes: Uint8Array; hash: string };

export type ParseInput = { id: string; absPath: string };

export type ParsedFile = ModuleParse & {
  id: string;
  contentHash?: string;
  references?: SourceReferences;
};

export function emptyParsed(id: string): ParsedFile {
  return { id, imports: [], facts: [], draft: emptyDraft() };
}

export function parseFileSync(
  absPath: string,
  fileId: string,
  source: ParseSource | undefined = capturedSource(absPath),
): ParsedFile {
  try {
    const bytes = source
      ? Buffer.from(
          source.bytes.buffer,
          source.bytes.byteOffset,
          source.bytes.byteLength,
        )
      : fs.readFileSync(absPath);

    const code = bytes.toString("utf-8");

    return {
      id: fileId,
      contentHash:
        source?.hash ?? createHash("sha256").update(bytes).digest("hex"),
      ...parseModule(code, fileId),
      references: sourceReferences(absPath, code),
    };
  }

  catch {
    return emptyParsed(fileId);
  }
}
