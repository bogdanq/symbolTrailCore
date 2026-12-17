/** Структурный индекс привязан к массиву фактов одного снимка; семантические поля не кэшируются. */
import type { Fact } from "../model/types.ts";
import type { ExportSite } from "../../file-graph/types";
import { exportDeclaration } from "./export-declaration";
import type {
  BindingScope,
  BindingScopes,
} from "../../lang/javascript/binding-scopes.ts";

const MEMBER_OWNER_KINDS = new Set<Fact["declKind"]>([
  "class",
  "variable",
  "object",
  "type",
]);

/** Внутреннее имя выражения не становится свойством или внешним binding. */
function expressionName(fact: Fact, member: boolean): string | undefined {
  const signature = fact.signature?.trimStart();

  if (!signature) return undefined;

  const match =
    fact.declKind === "function"
      ? /^(?:async\s+)?function\s*\*?\s+([^\s(<{]+)/.exec(signature)
      : fact.declKind === "class"
        ? /^class\s+([^\s<{]+)/.exec(signature)
        : undefined;

  const name = match?.[1];

  return name && (name !== fact.name || member) ? name : undefined;
}

class LocalFactIndex {
  readonly byName = new Map<string, Fact[]>();
  readonly bySymbol = new Map<string, Fact>();
  readonly classes = new Set<string>();
  readonly classSymbols = new Set<string>();
  readonly selfNames = new Set<string>();
  readonly bindings = new Map<string, BindingScope[]>();
  readonly destructured = new Set<string>();
  readonly valueTypes: ReadonlySet<number>;
  readonly hasScopes: boolean;
  private readonly expressionNames = new Map<string, string>();
  private readonly members = new Map<string, Map<string, Fact[]>>();
  private readonly declarations: Fact[] = [];
  private readonly exports = new Map<string, Fact | undefined>();

  constructor(facts: Fact[], scopes?: BindingScopes) {
    this.hasScopes = scopes !== undefined;
    this.valueTypes = new Set(scopes?.valueTypes);

    for (const scope of scopes?.bindings ?? []) {
      const named = this.bindings.get(scope.name) ?? [];

      named.push(scope);
      this.bindings.set(scope.name, named);

      if (scope.destructured && scope.symbol)
        this.destructured.add(scope.symbol);
    }

    for (const fact of facts) {
      if (fact.role !== "decl") continue;

      this.declarations.push(fact);

      if (!this.bySymbol.has(fact.symbol)) this.bySymbol.set(fact.symbol, fact);

      if (fact.declKind === "class") {
        this.classes.add(fact.name);
        this.classSymbols.add(fact.symbol);
      }
    }

    for (const fact of facts) {
      if (fact.role !== "decl") continue;

      const member = this.isMember(fact);
      const name = expressionName(fact, member);

      if (name) {
        this.selfNames.add(name);
        this.expressionNames.set(fact.symbol, name);
      }

      const named = this.byName.get(fact.name) ?? [];

      named.push(fact);
      this.byName.set(fact.name, named);

      if (member && fact.parent) {
        const members =
          this.members.get(fact.parent) ?? new Map<string, Fact[]>();

        const named = members.get(fact.name) ?? [];

        named.push(fact);
        members.set(fact.name, named);
        this.members.set(fact.parent, members);
      }
    }
  }

  isMember(fact: Fact): boolean {
    if (fact.declKind === "type-parameter") return false;

    const owner = fact.parent ? this.bySymbol.get(fact.parent) : undefined;

    return owner != null && MEMBER_OWNER_KINDS.has(owner.declKind);
  }

  selfName(fact: Fact): string | undefined {
    return this.expressionNames.get(fact.symbol);
  }

  member(owner: string, name: string, instance: boolean): Fact | undefined {
    let selected: Fact | undefined;

    for (const candidate of this.members.get(owner)?.get(name) ?? []) {
      if (
        this.classSymbols.has(owner) &&
        (candidate.object === "this") !== instance
      )
        continue;

      if (selected) return undefined;

      selected = candidate;
    }

    return selected;
  }

  exported(site: ExportSite): Fact | undefined {
    const key =
      site.offset == null ? `line:${site.line}` : `offset:${site.offset}`;

    if (!this.exports.has(key))
      this.exports.set(key, exportDeclaration(this.declarations, site));

    return this.exports.get(key);
  }
}

export class LocalFactIndexes {
  private readonly files = new WeakMap<Fact[], LocalFactIndex>();

  of(facts: Fact[], scopes?: BindingScopes): LocalFactIndex {
    let index = this.files.get(facts);

    if (!index || (scopes !== undefined && !index.hasScopes)) {
      index = new LocalFactIndex(facts, scopes);
      this.files.set(facts, index);
    }

    return index;
  }
}
