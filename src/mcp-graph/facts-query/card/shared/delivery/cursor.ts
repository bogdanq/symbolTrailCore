/** Проверка и кодирование переносимого курсора доставки карточки. */
import { z } from "zod";
import { ContinuationError, readContinuation } from "../continuation.ts";

const PREFIX = "page:3.";
const MAX_CURSOR_CHARS = 64_000;
const BASE64URL = /^[A-Za-z0-9_-]*$/;
const UTF8 = new TextDecoder("utf-8", { fatal: true });

const cursorSchema = z.strictObject({
  query: z.string().regex(/^[a-f0-9]{24}$/),
  offset: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  more: z.string().optional(),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
});

export type DeliveryCursor = z.infer<typeof cursorSchema>;

export function hasDeliveryPrefix(more: string): boolean {
  return more.trim().startsWith(PREFIX);
}

function decode(value: string): Buffer {
  if (!BASE64URL.test(value)) throw new ContinuationError("invalid");

  const bytes = Buffer.from(value, "base64url");

  if (bytes.toString("base64url") !== value)
    throw new ContinuationError("invalid");

  return bytes;
}

export function readDeliveryCursor(more?: string): DeliveryCursor | undefined {
  if (more === undefined || !hasDeliveryPrefix(more)) return undefined;

  try {
    const encoded = more.trim().slice(PREFIX.length);
    const fields = encoded.split(".");

    if (
      encoded.length > MAX_CURSOR_CHARS ||
      fields.length !== 4 ||
      !/^[1-9]\d*$/.test(fields[1]!)
    )
      throw new ContinuationError("invalid");

    const parsed = cursorSchema.safeParse({
      query: decode(fields[0]!).toString("hex"),
      offset: Number(fields[1]),
      ...(fields[2] ? { more: UTF8.decode(decode(fields[2])) } : {}),
      hash: decode(fields[3]!).toString("hex"),
    });

    if (!parsed.success || parsed.data.more?.startsWith("page:3"))
      throw new ContinuationError("invalid");

    readContinuation(parsed.data.more);

    return parsed.data;
  }

  catch (error) {
    if (error instanceof ContinuationError) throw error;

    throw new ContinuationError("invalid");
  }
}

export function writeDeliveryCursor(cursor: DeliveryCursor): string {
  return (
    PREFIX +
    [
      Buffer.from(cursor.query, "hex").toString("base64url"),
      cursor.offset,
      cursor.more ? Buffer.from(cursor.more).toString("base64url") : "",
      Buffer.from(cursor.hash, "hex").toString("base64url"),
    ].join(".")
  );
}
