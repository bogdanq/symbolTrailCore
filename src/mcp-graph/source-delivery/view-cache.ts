/** Планы продолжений принадлежат MCP-сессии и хранятся до её завершения. */
import type { PreparedCard } from "../facts-query/card/shared/delivery/prepared-card.ts";

type View = { baseHash: string; sourceRevision: string; card: PreparedCard };

export class SourceViewCache {
  private readonly views: Map<string, View>;

  constructor(previous?: SourceViewCache) {
    this.views = new Map(previous?.views);
  }

  save(base: PreparedCard, card: PreparedCard): void {
    this.views.set(`${card.query}:${card.hash}`, {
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
    const view = this.views.get(`${query}:${hash}`);

    return view?.baseHash === base.hash &&
      view.sourceRevision === base.sourceRevision
      ? view.card
      : undefined;
  }
}
