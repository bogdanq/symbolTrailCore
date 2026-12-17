/** Применение ответов TypeScript с кэшами одного прохода и отложенным анализом записей. */
import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import { SyntaxKind } from "../../../ts-runtime/ast.ts";
import type { Fact, FactsMap } from "../../model/types.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import type { LocalFactIndexes } from "../../resolution/fact-index.ts";
import { stampHit } from "../../resolution/origin.ts";
import type { AliasHit } from "../symbols/aliases.ts";
import { stampValueBinding } from "../bindings/call.ts";
import { stampImportBinding } from "../bindings/import.ts";
import type { OriginQuery } from "./queries.ts";
import { shorthandReferenceSymbol } from "../bindings/shorthand.ts";
import { interpretSymbol, type SymbolOrigin } from "../symbols/resolve.ts";
import { isValueImport } from "../bindings/value-import.ts";
import { stampAccessConsensus } from "../properties/consensus.ts";
import { stampReturnedValue } from "../properties/returned-calls.ts";
import { PropertyOriginResolver } from "../properties/origins.ts";
import { readsBeforePropertyAssignment } from "./assignment-order.ts";
import { stampImportDeclaration } from "./import-declaration.ts";
import {
  stampFollowed,
  type FollowedTargetContext,
} from "./followed-target.ts";

export class TscOriginResolver {
  private readonly aliases = new Map<number, AliasHit>();
  private readonly calls = new Map<number, SymbolOrigin | undefined>();
  private readonly values = new Map<number, SymbolOrigin | undefined>();
  private readonly bindings = new Map<number, Fact["binding"]>();
  private readonly importBindings = new Map<number, Fact["binding"]>();
  private readonly propertyOrigins: PropertyOriginResolver;
  private readonly targets: FollowedTargetContext;

  constructor(
    private readonly session: TscSession,
    private readonly factsMap: FactsMap,
    indexes: LocalFactIndexes,
  ) {
    this.propertyOrigins = new PropertyOriginResolver(session, factsMap);
    this.targets = { session, factsMap, indexes, aliases: this.aliases };
  }

  stamp(file: Node, query: OriginQuery, queried: Symbol | undefined): void {
    const { fact, position, imported } = query;

    if (fact.referenceKind === "property-key") {
      this.propertyOrigins.stamp(
        file,
        fact,
        position,
      );

      return;
    }

    if (imported?.pending) {
      if (isValueImport(this.session, queried))
        Object.assign(fact, imported.pending);

      return;
    }

    this.stampSymbol(
      file,
      query,
      queried,
    );
  }

  private stampSymbol(
    file: Node,
    query: OriginQuery,
    queried: Symbol | undefined,
  ): void {
    const { fact, symbolPosition } = query;

    const raw =
      queried &&
      shorthandReferenceSymbol(
        this.session,
        file.absPath,
        symbolPosition,
        fact,
        queried,
      );

    const returned = stampReturnedValue(
      this.targets,
      file,
      query,
      raw,
    );

    // При неудачном уточнении сохраняем локальное объявление.
    if (!raw || query.localRead) return;

    if (returned) {
      if (!fact.object)
        this.stampBindings(
          fact,
          raw,
          returned,
        );

      return;
    }

    if (
      readsBeforePropertyAssignment(
        this.session,
        file,
        query,
        raw,
      )
    )
      return;

    if (
      stampImportDeclaration(
        this.session,
        this.factsMap,
        file,
        fact,
        raw,
      )
    )
      return;

    this.stampBindings(fact, raw);

    if (query.needsOrigin !== false)
      this.stampOrigin(
        file,
        query,
        raw,
      );
  }

  private stampOrigin(file: Node, query: OriginQuery, raw: Symbol): void {
    const { fact, position } = query;

    if (
      stampAccessConsensus(
        this.targets,
        file,
        fact,
        position,
        raw,
      )
    )
      return;

    const followed = this.interpret(
      raw,
      fact.role === "call" || (fact.role === "ref" && fact.access !== "write"),
    );

    if (followed) {
      if (
        stampAccessConsensus(
          this.targets,
          file,
          fact,
          position,
          followed.symbol,
        )
      )
        return;

      stampFollowed(
        this.targets,
        file,
        fact,
        position,
        followed,
      );
    }

    this.stampFallbackBinding(
      file,
      fact,
      raw,
    );
  }

  private stampBindings(fact: Fact, raw: Symbol, returned = false): void {
    stampImportBinding(
      this.session,
      this.factsMap,
      fact,
      raw,
      this.importBindings,
    );

    if (fact.role !== "call" && !returned) return;

    stampValueBinding(
      this.session,
      this.factsMap,
      fact,
      raw,
      this.bindings,
    );
  }

  private stampFallbackBinding(file: Node, fact: Fact, raw: Symbol): void {
    if (
      !fact.origin &&
      !fact.lib &&
      fact.role === "call" &&
      raw.flags & SymbolFlags.Alias &&
      (raw.valueDeclaration ?? raw.declarations[0])?.kind ===
        SyntaxKind.VariableDeclaration &&
      fact.binding?.file === file.id &&
      !fact.binding.repo
    ) {
      stampHit(
        fact,
        { ...fact.binding, target: "binding" },
        file.id,
        "typescript",
      );
    }
  }

  private interpret(
    raw: Symbol,
    followsValue: boolean,
  ): SymbolOrigin | undefined {
    const interpreted = followsValue ? this.calls : this.values;

    if (!interpreted.has(raw.id)) {
      interpreted.set(
        raw.id,
        interpretSymbol(
          this.session,
          this.factsMap,
          raw,
          this.aliases,
          followsValue,
        ),
      );
    }

    return interpreted.get(raw.id);
  }
}
