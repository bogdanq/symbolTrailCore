/** Общий вход кодека; сохранение архива включается только для исходного тела parser IPC. */
import { decodeBodyArchive } from "./parsed-body/codec.ts";
import { rememberParsedBody } from "./parsed-body/ownership.ts";
import type { ParsedBody } from "./parsed-body/schema.ts";

export { encodeParsedBody } from "./parsed-body/codec.ts";

export {
  takeArchivedParsedBody,
  takePendingParsedBody,
} from "./parsed-body/ownership.ts";

export type { ParsedBody } from "./parsed-body/schema.ts";

export function decodeParsedBody(
  bytes: Uint8Array,
  rememberArchive = true,
): ParsedBody {
  const { body, ...estimates } = decodeBodyArchive(bytes);

  if (rememberArchive) rememberParsedBody(body, { bytes, ...estimates });

  return body;
}
