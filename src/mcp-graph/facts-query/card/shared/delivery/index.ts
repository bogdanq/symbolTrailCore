/** Подготовка логической карточки, проверка продолжения и доставка полного текста. */
import { createHash } from "node:crypto";
import { answerView } from "../../../../answer-context.ts";
import { formatCardCall } from "../../../../card-call.ts";
import { withSourceDependencies } from "../../../../source-dependencies.ts";
import type { QuerySource } from "../../../../types.ts";
import { ContinuationError } from "../continuation.ts";
import { deliveryContent, deliverFragment } from "./content.ts";
import { writeDeliveryCursor, type DeliveryCursor } from "./cursor.ts";
import { preparedCardCache, type PreparedCard } from "./prepared-cache.ts";

export { readDeliveryCursor } from "./cursor.ts";

type CardText = { text: string; tailLines: ReadonlySet<number> };

function prepareCard(
  src: QuerySource,
  method: string,
  args: Record<string, unknown>,
  text: string,
  tailLines: ReadonlySet<number>,
): PreparedCard {
  return {
    text,
    query: answerView(
      src,
      method,
      args,
    ),
    hash: createHash("sha256")
      .update(text)
      .update(JSON.stringify([...tailLines]))
      .digest("hex"),
    content: deliveryContent(text, tailLines),
  };
}

function deliverPreparedCard(
  card: PreparedCard,
  method: string,
  args: Record<string, unknown>,
  maxChars: number,
  cursor?: DeliveryCursor,
): string {
  if (cursor && (cursor.query !== card.query || cursor.hash !== card.hash))
    throw new ContinuationError("changed");

  if (!cursor && card.text.length <= maxChars) return card.text;

  const start = cursor?.offset ?? 0;

  if (start >= card.content.text.length) throw new ContinuationError("invalid");

  const more = typeof args.more === "string" ? args.more : undefined;

  return deliverFragment(
    card.content,
    start,
    maxChars,
    (offset) =>
      `page ${formatCardCall(method, {
        ...args,
        more: writeDeliveryCursor({
          query: card.query,
          hash: card.hash,
          offset,
          more,
        }),
      })}`,
  );
}

export function deliverCard(
  src: QuerySource,
  method: string,
  args: Record<string, unknown>,
  text: string,
  maxChars: number,
  tailLines: ReadonlySet<number>,
  cursor?: DeliveryCursor,
): string {
  if (!cursor && text.length <= maxChars) return text;

  return deliverPreparedCard(
    prepareCard(
      src,
      method,
      args,
      text,
      tailLines,
    ),
    method,
    args,
    maxChars,
    cursor,
  );
}

export async function deliverCachedCard(
  src: QuerySource,
  method: string,
  args: Record<string, unknown>,
  maxChars: number,
  cursor: DeliveryCursor | undefined,
  build: () => Promise<CardText>,
): Promise<string> {
  const card = await preparedCardCache.load(
    src,
    method,
    args,
    async () => {
      const { value, dependencies } = await withSourceDependencies(build);

      return {
        card: prepareCard(
          src,
          method,
          args,
          value.text,
          value.tailLines,
        ),
        dependencies,
      };
    },
  );

  return deliverPreparedCard(
    card,
    method,
    args,
    maxChars,
    cursor,
  );
}
