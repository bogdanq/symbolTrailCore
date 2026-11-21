import type { Checker, Symbol, Type } from "../../../ts-runtime/sync.ts";
import type { FactsMap } from "../../model/types.ts";
import type { OriginHit } from "../../resolution/origin.ts";
import type { TscSession } from "../../semantic/session.ts";
import { followSymbol, type AliasHit } from "../symbols/aliases.ts";
import { hitFromSymbol } from "../declarations/resolve.ts";

export class OverrideTargets {
  private readonly memo = new Map<number, AliasHit>();

  private readonly basesByClass = new Map<
    number,
    readonly Type[] | undefined
  >();

  constructor(
    private readonly session: TscSession,
    private readonly factsMap: FactsMap,
    private readonly checker: Checker,
  ) {}

  resolve(raw: Symbol): OriginHit | undefined {
    const method = followSymbol(
      this.session,
      raw,
      this.memo,
    );

    const parent = method.getParent();

    if (!parent) return undefined;

    let bases = this.basesByClass.get(parent.id);

    if (!this.basesByClass.has(parent.id)) {
      const classType = this.checker.getDeclaredTypeOfSymbol(parent);
      bases = classType.getBaseTypes();
      this.basesByClass.set(parent.id, bases);
    }

    if (!bases?.length) return undefined;

    for (const base of bases) {
      const prop = this.checker.getPropertyOfType(base, method.name);

      if (!prop || prop.id === method.id) continue;

      const resolved = followSymbol(
        this.session,
        prop,
        this.memo,
      );

      const hit = hitFromSymbol(
        this.session,
        this.factsMap,
        resolved,
      );

      if (hit) return hit;
    }

    return undefined;
  }
}
