/** Кодек возвращает обычное тело и оценки размера, не регистрируя владение данными. */
import { serialize, deserialize } from "node:v8";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { packFacts, unpackFacts } from "../packed-facts.ts";
import { semanticBytes } from "../semantic-bytes.ts";
import { ARCHIVE_VERSION, isBodyArchive, type ParsedBody } from "./schema.ts";

const COMPRESSION_LEVEL = 1;

export function encodeParsedBody(
  body: ParsedBody,
  measureDecoded = true,
): Uint8Array {
  return deflateRawSync(
    serialize({
      version: ARCHIVE_VERSION,
      facts: packFacts(body.facts, measureDecoded),
      ...(Object.prototype.hasOwnProperty.call(body, "scopes")
        ? {
            scopes: body.scopes,
            ...(measureDecoded
              ? { scopesBytes: semanticBytes(body.scopes) }
              : {}),
          }
        : {}),
    }),
    { level: COMPRESSION_LEVEL },
  );
}

export function decodeBodyArchive(bytes: Uint8Array): {
  body: ParsedBody;
  factsBytes?: number;
  scopesBytes?: number;
} {
  const value: unknown = deserialize(inflateRawSync(bytes));

  if (!isBodyArchive(value)) throw new Error("Invalid archived parse body");

  const facts = unpackFacts(value.facts, true);

  return {
    body: {
      facts,
      ...(Object.prototype.hasOwnProperty.call(value, "scopes")
        ? { scopes: value.scopes }
        : {}),
    },
    factsBytes: value.facts.decodedBytes,
    scopesBytes: value.scopesBytes,
  };
}
