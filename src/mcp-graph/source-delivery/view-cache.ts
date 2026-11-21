/** Планы продолжений разделены по MCP-сессиям и учитываются в общем бюджете. */
import { cardCache } from "../cache/card-cache.ts";
import { cacheWeight } from "../cache/weight.ts";
import type { PreparedCard } from "../facts-query/card/shared/delivery/prepared-card.ts";

type View = { baseHash: string; sourceRevision: string; card: PreparedCard };

const views = cardCache.namespace<View>("source-views", {
  weight: (key, view) => cacheWeight([key, view], Number.MAX_SAFE_INTEGER),
});

export class SourceViewCache {
  private readonly owner: number;

  constructor(previous?: SourceViewCache) {
    this.owner = previous?.owner ?? cardCache.ownerId(this);
  }

  private key(query: string, hash: string): string {
    return JSON.stringify([this.owner, query, hash]);
  }

  save(base: PreparedCard, card: PreparedCard): void {
    views.set(this.key(card.query, card.hash), {
      baseHash: base.hash,
      sourceRevision: base.sourceRevision,
      card,
    });
  }

  load(
    query: string,
    hash: string,
    base: PreparedCard,
  ): PreparedCard | undefined {
    const found = views.get(this.key(query, hash));

    if (!found.hit) return undefined;

    const view = found.value;

    return view.baseHash === base.hash &&
      view.sourceRevision === base.sourceRevision
      ? view.card
      : undefined;
  }
}
