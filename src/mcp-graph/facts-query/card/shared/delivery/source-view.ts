/** Продолжение удерживает исходный план вычитания уже доставленных строк. */
import type { QuerySource } from "../../../../types.ts";
import { projectSources } from "../../../../source-delivery/projection.ts";
import type { SourceHistory } from "../../../../source-delivery/session.ts";
import { ContinuationError } from "../continuation.ts";
import type { DeliveryCursor } from "./cursor.ts";
import { prepareCard, type PreparedCard } from "./prepared-card.ts";

export function sourceDeliveryCard(
  src: QuerySource,
  method: string,
  args: Record<string, unknown>,
  base: PreparedCard,
  cursor: DeliveryCursor | undefined,
  history: SourceHistory | undefined,
): PreparedCard {
  if (cursor) {
    if (cursor.query !== base.query) throw new ContinuationError("changed");

    if (cursor.hash === base.hash) return base;

    const saved = history?.loadView(
      cursor.query,
      cursor.hash,
      base,
    );

    if (!saved) throw new ContinuationError("changed");

    return saved;
  }

  if (!history || !base.sources.length) return base;

  const projected = projectSources(base, (source) => history.covered(source));

  if (projected === base) return base;

  const card = prepareCard(
    src,
    method,
    args,
    projected,
  );

  history.saveView(base, card);

  return card;
}
