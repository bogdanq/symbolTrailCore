import type { Node } from "../../../file-graph/types.ts";
import type { Fact, FactsMap } from "../../model/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import type { LocalFactIndexes } from "../../resolution/fact-index.ts";
import { callAtPosition } from "../session/queries.ts";
import { stampHit } from "../../resolution/origin.ts";
import type { AliasHit } from "../symbols/aliases.ts";
import type { SymbolOrigin } from "../symbols/resolve.ts";
import { constructedMemberHit } from "../receivers/constructed-members.ts";
import { stampLibTarget } from "../../libraries/typescript.ts";

export type FollowedTargetContext = {
  session: TscSession;
  factsMap: FactsMap;
  aliases: Map<number, AliasHit>;
  indexes: LocalFactIndexes;
};

export function stampFollowed(
  context: FollowedTargetContext,
  file: Node,
  fact: Fact,
  position: number,
  followed: SymbolOrigin,
): void {
  if (followed.hit) {
    const call =
      followed.hit.target === "contract" && fact.role === "call"
        ? callAtPosition(
            context.session,
            file.absPath,
            position,
          )
        : undefined;

    const implementation = call
      ? constructedMemberHit(
          context.session,
          context.factsMap,
          call,
          fact.name,
          context.aliases,
          context.indexes,
        )
      : undefined;

    const target = implementation ?? followed.hit;

    if (
      fact.originResolution?.source === "import" &&
      fact.origin?.file === target.file &&
      fact.origin.symbol === target.symbol &&
      fact.origin.repo === target.repo
    )
      return;

    stampHit(
      fact,
      target,
      file.id,
      "typescript",
    );

    return;
  }

  if (fact.origin) return;

  stampLibTarget(
    context.session,
    context.factsMap,
    file,
    fact,
    position,
    followed.symbol,
  );
}
