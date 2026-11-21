/** Подготовка логической карточки, проверка продолжения и доставка полного текста. */
import { formatCardCall } from "../../../../card-call.ts";
import { withSourceDependencies } from "../../../../source-dependencies.ts";
import type { QuerySource } from "../../../../types.ts";
import { ContinuationError } from "../continuation.ts";
import { deliverFragment } from "./content.ts";
import { writeDeliveryCursor, type DeliveryCursor } from "./cursor.ts";
import { preparedCardCache } from "./prepared-cache.ts";
import { prepareCard, type PreparedCard } from "./prepared-card.ts";
import { sourceDeliveryCard } from "./source-view.ts";
import { captureSourceOutput } from "../../../../source-delivery/output.ts";
import type { SourceHistory } from "../../../../source-delivery/session.ts";

export { readDeliveryCursor } from "./cursor.ts";

type CardText = { text: string; tailLines: ReadonlySet<number> };

function deliverPreparedCard(
  card: PreparedCard,
  method: string,
  args: Record<string, unknown>,
  maxChars: number,
  cursor?: DeliveryCursor,
  history?: SourceHistory,
): string {
  if (cursor && (cursor.query !== card.query || cursor.hash !== card.hash))
    throw new ContinuationError("changed");

  if (!cursor && card.text.length <= maxChars) {
    history?.receiveAll(card.sources);

    return card.text;
  }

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
    (start, end) =>
      history?.receive(
        `${card.query}:${card.hash}:${card.sourceRevision}`,
        card.content.sources,
        start,
        end,
      ),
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
      { text, tailLines, sources: [] },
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
  history?: SourceHistory,
): Promise<string> {
  const card = await preparedCardCache.load(
    src,
    method,
    args,
    async () => {
      const { value, dependencies } = await withSourceDependencies(() =>
        captureSourceOutput(build),
      );

      return {
        card: prepareCard(
          src,
          method,
          args,
          value,
        ),
        dependencies,
      };
    },
  );

  const delivered = sourceDeliveryCard(
    src,
    method,
    args,
    card,
    cursor,
    history,
  );

  return deliverPreparedCard(
    delivered,
    method,
    args,
    maxChars,
    cursor,
    history,
  );
}
