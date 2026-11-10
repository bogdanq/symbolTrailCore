/** Выбор сохранённого кандидата переносится в области существующего more. */
import { z } from "zod";
import { cardMore } from "./continuation.ts";

const PREFIX = "candidate:";

const selectionSchema = z.strictObject({
  index: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  position: z
    .number()
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER)
    .optional(),
  scope: z.string().optional(),
  target: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});

export type CandidateSelection = z.infer<typeof selectionSchema>;

export function candidateMore(selection: CandidateSelection): string {
  const value = selectionSchema.parse(selection);

  return PREFIX + Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function selectedCandidate(
  more?: string,
): CandidateSelection | undefined {
  const key = cardMore(more).key;

  if (!key?.startsWith(PREFIX)) return undefined;

  try {
    const encoded = key.slice(PREFIX.length);
    const bytes = Buffer.from(encoded, "base64url");

    if (bytes.toString("base64url") !== encoded)
      throw new Error("Invalid candidate selection");

    return selectionSchema.parse(JSON.parse(bytes.toString("utf8")));
  }

  catch {
    throw new Error("Invalid candidate selection");
  }
}
