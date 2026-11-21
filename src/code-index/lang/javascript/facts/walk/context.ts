/** Состояние AST-обхода и восстановление лексических областей. */
import type { Fact } from "../../../../fact-graph/model/types.ts";
import { SourceLines } from "../../../../source-lines.ts";
import type { AstNode } from "./ast.ts";
import type { ImportClauseCache } from "../../import-clause.ts";
import type { BindingScope, BindingVisibility } from "../../binding-scopes.ts";

export {
  emit,
  emitDecl,
  disambiguateCollidingDecls,
  type FactDraft,
} from "./fact-emission.ts";

export { takeIdent, takeSpan, isTaken, takeCalleeIdent } from "./taken.ts";

export type VisitFn = (ctx: WalkContext, node: AstNode) => void;

export type WalkContext = {
  file: string;
  source?: string;
  lines?: SourceLines;
  importClauses?: ImportClauseCache;
  facts: Fact[];
  /** Точные родители фактов на время обхода, до устранения коллизий symbol. */
  parentDeclarations: Map<Fact, Fact>;
  /** Области имён сохраняют точное объявление до устранения коллизий symbol. */
  bindingScopes: Map<Fact, BindingVisibility[]>;
  /** Синтаксические имена, пока не представленные вершинами графа. */
  unindexedBindings: BindingScope[];
  valueTypes: number[];
  /** Именованные значения объектных литералов по началу AST-узла. */
  objectDeclarations: Map<number, Fact>;
  /** Поля, созданные первым присваиванием, по началу присваивания. */
  assignedDeclarations: Map<number, Fact>;
  /** Идентификаторы, уже учтённые как decl / call / import / type — не emit ref повторно. */
  taken: Map<number, number | Set<number>>;
  /** Непосредственный AST-родитель, если он уже известен обходу. */
  astParent?: AstNode;
  inFunction?: string;
  inClass?: string;
  classDeclaration?: Fact;
  /** Класс лексического this; обычная вложенная функция его сбрасывает. */
  thisDeclaration?: Fact;
  /** Исполняющая или типовая область; значения полей и объектов её не переключают. */
  parentDeclaration?: Fact;
  /** Тело вложенного контрактного объекта, адресуемое через объявление свойства. */
  typeMemberBody?: AstNode;
  /** текущий class с `extends` (методы могут нести `overrides`) */
  hasExtends?: boolean;
  /** имя JSX-атрибута, пока обходится его value */
  jsxAttr?: string;
  visit: (node: AstNode, parent?: AstNode) => void;
};

export function createWalkContext(
  file: string,
  visitNode: VisitFn,
  source?: string,
  importClauses?: ImportClauseCache,
): WalkContext {
  const ctx: WalkContext = {
    file,
    source,
    importClauses,
    lines: source == null ? undefined : new SourceLines(source),
    facts: [],
    parentDeclarations: new Map(),
    bindingScopes: new Map(),
    unindexedBindings: [],
    valueTypes: [],
    objectDeclarations: new Map(),
    assignedDeclarations: new Map(),
    taken: new Map(),
    visit(node, parent) {
      const previous = ctx.astParent;
      ctx.astParent = parent;

      try {
        visitNode(ctx, node);
      }

      finally {
        ctx.astParent = previous;
      }
    },
  };

  return ctx;
}

function withField<
  K extends
    | "inFunction"
    | "inClass"
    | "parentDeclaration"
    | "hasExtends"
    | "jsxAttr"
    | "thisDeclaration",
>(ctx: WalkContext, key: K, value: WalkContext[K], fn: () => void) {
  const prev = ctx[key];
  ctx[key] = value;

  try {
    fn();
  }

  finally {
    ctx[key] = prev;
  }
}

export function withFunction(ctx: WalkContext, name: string, fn: () => void) {
  withField(
    ctx,
    "inFunction",
    name,
    fn,
  );
}

export function withClass(ctx: WalkContext, name: string, fn: () => void) {
  withField(
    ctx,
    "inClass",
    name,
    fn,
  );
}

export function withClassScope(
  ctx: WalkContext,
  declaration: Fact,
  fn: () => void,
) {
  const previous = {
    inClass: ctx.inClass,
    parentDeclaration: ctx.parentDeclaration,
    classDeclaration: ctx.classDeclaration,
    thisDeclaration: ctx.thisDeclaration,
  };

  ctx.inClass = declaration.name;
  ctx.parentDeclaration = declaration;
  ctx.classDeclaration = declaration;
  ctx.thisDeclaration = undefined;

  try {
    fn();
  }

  finally {
    Object.assign(ctx, previous);
  }
}

export function withThis(
  ctx: WalkContext,
  declaration: Fact | undefined,
  fn: () => void,
) {
  withField(
    ctx,
    "thisDeclaration",
    declaration,
    fn,
  );
}

export function withParent(
  ctx: WalkContext,
  declaration: Fact,
  fn: () => void,
) {
  withField(
    ctx,
    "parentDeclaration",
    declaration,
    fn,
  );
}

export function withExtends(
  ctx: WalkContext,
  hasExtends: boolean,
  fn: () => void,
) {
  withField(
    ctx,
    "hasExtends",
    hasExtends,
    fn,
  );
}

export function withJsxAttr(ctx: WalkContext, name: string, fn: () => void) {
  withField(
    ctx,
    "jsxAttr",
    name,
    fn,
  );
}

export function visitChildren(ctx: WalkContext, node: AstNode) {
  for (const child of node.namedChildren) ctx.visit(child, node);
}
