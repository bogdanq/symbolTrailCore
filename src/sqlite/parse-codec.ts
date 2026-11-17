/** Версионированный синтаксис: метаданные читаются отдельно от сжатых фактов. */
import {
  archivedParsedBodyOf,
  decodeArchivedParsedBody,
  type ParsedFile,
} from "../code-index/run/parse/index.ts";
import { ParseCacheError } from "./parse-codec/error.ts";
import {
  bodyJson,
  bodyArchive,
  encodeArchivedPayload,
  encodePayload,
  hasMetadata,
  metadataJson,
} from "./parse-codec/payload.ts";
import { isParsedFile, parsedMetadata, record } from "./parse-codec/schema.ts";

export type EncodedParsedFile = { contentHash: string; payload: Uint8Array };

export function encodeParsedFile(parsed: ParsedFile): Buffer {
  const archived = archivedParsedBodyOf(parsed);

  if (archived) return encodeArchivedPayload(parsedMetadata(parsed), archived);

  return encodePayload(parsedMetadata(parsed), {
    facts: parsed.facts,
    ...(parsed.scopes ? { scopes: parsed.scopes } : {}),
  });
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  }

  catch (cause) {
    throw new ParseCacheError("Некорректный JSON синтаксического кэша", cause);
  }
}

/** Лёгкие данные нужны всему графу; факты и scopes распаковываются по требованию. */
export function decodeParsedMetadata(payload: unknown): ParsedFile {
  if (!hasMetadata(payload)) return decodeParsedFile(payload);

  const metadata = parseJson(metadataJson(payload));

  const parsed: unknown = record(metadata)
    ? { ...metadata, facts: [] }
    : undefined;

  if (!isParsedFile(parsed))
    throw new ParseCacheError("Некорректные метаданные синтаксического кэша");

  let decoded: ParsedFile | undefined;

  const load = () => (decoded ??= decodeParsedFile(payload));

  return {
    ...parsed,
    get facts() {
      return load().facts;
    },
    get scopes() {
      return load().scopes;
    },
  };
}

export function decodeParsedFile(payload: unknown): ParsedFile {
  const archived = bodyArchive(payload);

  let parsed: unknown;

  if (archived) {
    try {
      parsed = decodeArchivedParsedBody(archived);
    }

    catch (cause) {
      throw new ParseCacheError(
        "Не удалось распаковать синтаксический кэш",
        cause,
      );
    }
  }

  else parsed = parseJson(bodyJson(payload));

  if (hasMetadata(payload)) {
    const metadata = parseJson(metadataJson(payload));

    parsed = {
      ...(record(metadata) ? metadata : {}),
      ...(record(parsed) ? parsed : {}),
    };
  }

  if (!isParsedFile(parsed))
    throw new ParseCacheError("Некорректная структура синтаксического кэша");

  return parsed;
}
