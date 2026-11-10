/** Применение точной контрактной или библиотечной цели ключа свойства. */
import type { Fact, FactsMap } from "../../model/types.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import { stampHit, type OriginHit } from "../../resolution/origin.ts";
import {
  hitFromSymbol,
  stampPropertyConsensus,
} from "../declarations/resolve.ts";
import { stampLibTarget } from "../../libraries/typescript.ts";
import { PropertyKeyResolver } from "./keys.ts";

export class PropertyOriginResolver {
  private readonly hits = new Map<number, OriginHit | undefined>();
  private readonly keys: PropertyKeyResolver;

  constructor(
    private readonly session: TscSession,
    private readonly factsMap: FactsMap,
  ) {
    this.keys = new PropertyKeyResolver(session);
  }

  stamp(file: Node, fact: Fact, position: number): void {
    const resolved = this.keys.resolve(
      file.absPath,
      fact,
      position,
    );

    if (!resolved) return;

    const { symbol, reason } = resolved;

    if (
      stampPropertyConsensus(
        this.session,
        this.factsMap,
        fact,
        file.id,
        symbol,
        reason,
      )
    )
      return;

    if (!this.hits.has(symbol.id)) {
      this.hits.set(
        symbol.id,
        hitFromSymbol(
          this.session,
          this.factsMap,
          symbol,
        ),
      );
    }

    const hit = this.hits.get(symbol.id);

    if (hit) {
      stampHit(
        fact,
        hit,
        file.id,
        "typescript",
      );

      return;
    }

    stampLibTarget(
      this.session,
      this.factsMap,
      file,
      fact,
      position,
      symbol,
    );
  }
}
