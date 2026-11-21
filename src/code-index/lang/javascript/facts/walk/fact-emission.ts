/** Построение фактов и идентификаторов объявлений из состояния обхода. */
import type { DeclKind, Fact } from "../../../../fact-graph/model/types.ts";
import { declSpanStart, type AstNode } from "./ast.ts";
import type { WalkContext } from "./context.ts";
import { takeIdent } from "./taken.ts";
import { bindingScope, bindingSpace } from "./binding-scope.ts";
import type { BindingVisibility } from "../../binding-scopes.ts";

export type FactDraft = Omit<
  Fact,
  "symbol" | "line" | "inFunction" | "inClass"
> & {
  inFunction?: string;
  inClass?: string;
  /** Владелец объявления, не меняющий исполняющую область его значения. */
  declarationOwner?: Fact;
};

function lineOf(node: AstNode): number {
  return node.startPosition.row + 1;
}

function symbolOf(
  ctx: WalkContext,
  name: string,
  declKind: DeclKind | undefined,
  role: Fact["role"],
  inFunction: string | undefined,
  inClass: string | undefined,
): string {
  return `${ctx.file}/${inClass ?? ""}/${inFunction ?? ""}/${name}/${declKind ?? role}`;
}

/** Коллизии symbol разрешаются по span; parent сохраняет точное объявление из AST. */
export function disambiguateCollidingDecls(
  facts: Fact[],
  parents: ReadonlyMap<Fact, Fact>,
): void {
  const groups = new Map<string, { count: number; hasSpans: boolean }>();

  for (const fact of facts) {
    if (fact.role !== "decl") continue;

    const group = groups.get(fact.symbol) ?? { count: 0, hasSpans: true };

    group.count++;
    group.hasSpans &&= fact.span_start != null;
    groups.set(fact.symbol, group);
  }

  const collisions = new Set<string>();

  for (const [symbol, group] of groups) {
    if (group.count > 1 && group.hasSpans) collisions.add(symbol);
  }

  if (collisions.size === 0) return;

  for (const fact of facts) {
    if (fact.role !== "decl" || !collisions.has(fact.symbol)) continue;

    fact.symbol = `${fact.symbol}/${fact.span_start}`;
  }

  for (const [fact, parent] of parents) {
    fact.parent = parent.symbol;
  }
}

function attachParent(ctx: WalkContext, row: Fact, draft: FactDraft): void {
  const declaration =
    draft.role === "decl"
      ? (draft.declarationOwner ?? ctx.parentDeclaration)
      : ctx.parentDeclaration;

  const parent = draft.parent ?? declaration?.symbol;

  if (parent) row.parent = parent;

  if (declaration && parent === declaration.symbol) {
    ctx.parentDeclarations.set(row, declaration);
  }
}

function attachSyntax(row: Fact, node: AstNode, draft: FactDraft): void {
  if (draft.name_start != null) row.name_start = draft.name_start;

  if (draft.name_end != null) row.name_end = draft.name_end;

  if (draft.referenceKind) row.referenceKind = draft.referenceKind;

  if (draft.role === "call") {
    row.call_start = draft.call_start;
    row.call_end = draft.call_end;
  }

  if (draft.role !== "decl") return;

  row.span_start = draft.span_start ?? node.startIndex;
  row.span_end = draft.span_end ?? node.endIndex;

  if (draft.signature) row.signature = draft.signature;

  if (draft.importBinding) row.importBinding = { ...draft.importBinding };

  if (draft.overrides) row.overrides = draft.overrides;
}

/**
 * Мерджит данные узла AST с контекстом обхода: проставляет отсутствующие поля
 * (scope, parent), генерирует ID символа и сохраняет факт в индекс.
 */
export function emit(
  ctx: WalkContext,
  node: AstNode,
  fact: FactDraft,
  offset?: number,
): Fact {
  const inFunction = fact.inFunction ?? ctx.inFunction;
  const inClass = fact.inClass ?? ctx.inClass;

  const row: Fact = {
    role: fact.role,
    name: fact.name,
    symbol: symbolOf(
      ctx,
      fact.name,
      fact.declKind,
      fact.role,
      inFunction,
      inClass,
    ),
    line: offset != null && ctx.lines ? ctx.lines.lineAt(offset) : lineOf(node),
  };

  if (fact.declKind) row.declKind = fact.declKind;

  if (inFunction) row.inFunction = inFunction;

  if (inClass) row.inClass = inClass;

  if (fact.args?.length) row.args = fact.args;

  if (fact.object) row.object = fact.object;

  if (fact.isNew) row.isNew = true;

  attachParent(
    ctx,
    row,
    fact,
  );

  attachSyntax(
    row,
    node,
    fact,
  );

  if (fact.access) row.access = fact.access;

  if (
    (fact.role === "ref" || fact.role === "call") &&
    (fact.jsxAttr ?? ctx.jsxAttr)
  ) {
    row.jsxAttr = fact.jsxAttr ?? ctx.jsxAttr;
  }

  ctx.facts.push(row);

  return row;
}

export function emitDecl(
  ctx: WalkContext,
  node: AstNode,
  nameNode: AstNode | null | undefined,
  draft: Omit<FactDraft, "role" | "span_start" | "span_end"> & {
    name: string;
    declKind: DeclKind;
  },
): Fact {
  const fact = emit(
    ctx,
    nameNode ?? node,
    {
      role: "decl",
      span_start: declSpanStart(node),
      span_end: node.endIndex,
      ...draft,
    },
  );

  const scope = bindingScope(node, draft.declKind);
  const scopes: BindingVisibility[] = [];

  if (scope)
    scopes.push({
      ...scope,
      space: bindingSpace(node, draft.declKind),
    });

  if (node.type === "class" && nameNode) {
    scopes.push({
      start: node.startIndex,
      end: node.endIndex,
      space: "both",
    });
  }

  if (scopes.length) ctx.bindingScopes.set(fact, scopes);

  takeIdent(ctx, nameNode);

  return fact;
}
