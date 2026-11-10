import { deflateRawSync, inflateRawSync } from "node:zlib";
import { ParseCacheError } from "./error.ts";

const PAYLOAD_MAGIC = Buffer.from("STPC", "ascii");
const LEGACY_PAYLOAD_VERSION = 1;
const PAYLOAD_VERSION = 2;
const PAYLOAD_HEADER_SIZE = PAYLOAD_MAGIC.length + 1;
const METADATA_LENGTH_BYTES = 4;
const METADATA_START = PAYLOAD_HEADER_SIZE + METADATA_LENGTH_BYTES;
const COMPRESSION_LEVEL = 1;

export function hasMetadata(payload: unknown): payload is Buffer {
  return (
    Buffer.isBuffer(payload) &&
    payload.subarray(0, PAYLOAD_MAGIC.length).equals(PAYLOAD_MAGIC) &&
    payload[PAYLOAD_MAGIC.length] === PAYLOAD_VERSION
  );
}

function metadataEnd(payload: Buffer): number {
  if (payload.length < METADATA_START)
    throw new ParseCacheError("Неполный заголовок синтаксического кэша");

  const end = METADATA_START + payload.readUInt32LE(PAYLOAD_HEADER_SIZE);

  if (end >= payload.length)
    throw new ParseCacheError(
      "Некорректная длина метаданных синтаксического кэша",
    );

  return end;
}

export function encodePayload(metadata: unknown, body: unknown): Buffer {
  const encoded = Buffer.from(JSON.stringify(metadata));
  const length = Buffer.alloc(METADATA_LENGTH_BYTES);
  length.writeUInt32LE(encoded.length);

  return Buffer.concat([
    PAYLOAD_MAGIC,
    Buffer.from([PAYLOAD_VERSION]),
    length,
    encoded,
    deflateRawSync(JSON.stringify(body), { level: COMPRESSION_LEVEL }),
  ]);
}

export function metadataJson(payload: Buffer): string {
  return payload
    .subarray(METADATA_START, metadataEnd(payload))
    .toString("utf8");
}

export function bodyJson(payload: unknown): string {
  if (
    !Buffer.isBuffer(payload) ||
    payload.length <= PAYLOAD_HEADER_SIZE ||
    !payload.subarray(0, PAYLOAD_MAGIC.length).equals(PAYLOAD_MAGIC)
  )
    throw new ParseCacheError("Неизвестный формат синтаксического кэша");

  const version = payload[PAYLOAD_MAGIC.length];

  if (version !== LEGACY_PAYLOAD_VERSION && version !== PAYLOAD_VERSION)
    throw new ParseCacheError(
      `Неподдерживаемая версия сжатия синтаксического кэша: ${version}`,
    );

  try {
    const offset = hasMetadata(payload)
      ? metadataEnd(payload)
      : PAYLOAD_HEADER_SIZE;

    return inflateRawSync(payload.subarray(offset)).toString("utf8");
  }

  catch (cause) {
    throw new ParseCacheError(
      "Не удалось распаковать синтаксический кэш",
      cause,
    );
  }
}
