/** Кэш запросов неизменяемого TS-снимка, общий для origin и signature fallback. */
import {
  getTokenAtPosition,
  isCallExpression,
  type Node as TsNode,
  type SourceFile,
} from "../../../ts-runtime/ast.ts";
import type { Signature } from "../../../ts-runtime/sync.ts";
import type { Fact } from "../../model/types.ts";
import { identOffset } from "../../resolution/origin.ts";
import { sourceLinesOf, type TscSession } from "../../semantic/session.ts";
import { createSessionMemo } from "../../semantic/memo.ts";

/** Исключённые стандартные цели не требуют повторного signature fallback. */
export const standardLibraryCalls = createSessionMemo(
  () => new WeakSet<TsNode>(),
);

const signaturesBySession = new WeakMap<
  TscSession,
  WeakMap<TsNode, Signature | undefined>
>();

const positionsBySession = new WeakMap<
  TscSession,
  WeakMap<Fact, number | undefined>
>();

const callsBySession = new WeakMap<
  TscSession,
  Map<
    string,
    {
      source: SourceFile | undefined;
      positions: Map<number, TsNode | undefined>;
    }
  >
>();

const declarationsBySession = new WeakMap<
  TscSession,
  WeakMap<
    Fact[],
    {
      all: Fact[];
      byEnd: Map<number, Fact[]>;
    }
  >
>();

/** Состав фактов снимка уже фиксирован; origin не меняет span объявлений. */
export function declarationCandidates(
  session: TscSession,
  facts: Fact[],
  end?: number,
): Fact[] {
  let files = declarationsBySession.get(session);

  if (!files) {
    files = new WeakMap();
    declarationsBySession.set(session, files);
  }

  let index = files.get(facts);

  if (!index) {
    index = { all: [], byEnd: new Map() };

    for (const fact of facts) {
      if (fact.role !== "decl") continue;

      index.all.push(fact);

      if (fact.span_end == null) continue;

      const group = index.byEnd.get(fact.span_end) ?? [];
      group.push(fact);
      index.byEnd.set(fact.span_end, group);
    }

    files.set(facts, index);
  }

  return end == null ? index.all : (index.byEnd.get(end) ?? []);
}

/** Поиск объемлющего вызова нужен и библиотекам, и signature fallback. */
export function callAtPosition(
  session: TscSession,
  absPath: string,
  pos: number,
): TsNode | undefined {
  let files = callsBySession.get(session);

  if (!files) {
    files = new Map();
    callsBySession.set(session, files);
  }

  let file = files.get(absPath);

  if (!file) {
    file = {
      source: session.project.program.getSourceFile(absPath),
      positions: new Map(),
    };

    files.set(absPath, file);
  }

  const { source, positions } = file;

  if (positions.has(pos)) return positions.get(pos);

  let node: TsNode | undefined = source
    ? getTokenAtPosition(source, pos)
    : undefined;

  while (node && !isCallExpression(node)) {
    const parent: TsNode | undefined = node.parent;
    node = parent && parent !== node ? parent : undefined;
  }

  positions.set(pos, node);

  return node;
}

/** Поля позиции не меняются при обогащении факта. Не ищем имя заново на каждом этапе. */
export function factPosition(
  session: TscSession,
  fileId: string,
  fact: Fact,
): number | undefined {
  let positions = positionsBySession.get(session);

  if (!positions) {
    positions = new WeakMap();
    positionsBySession.set(session, positions);
  }

  if (positions.has(fact)) return positions.get(fact);

  const position = identOffset(
    session.sources.get(fileId) ?? "",
    fact,
    sourceLinesOf(session, fileId).starts,
  );

  positions.set(fact, position);

  return position;
}

/** Неизменяемый снимок: TSC и SCIP используют один ответ для того же узла вызова. */
export function resolvedSignatureOf(
  session: TscSession,
  call: TsNode,
): Signature | undefined {
  let signatures = signaturesBySession.get(session);

  if (!signatures) {
    signatures = new WeakMap();
    signaturesBySession.set(session, signatures);
  }

  if (signatures.has(call)) return signatures.get(call);

  const signature = session.project.checker.getResolvedSignature(call);
  signatures.set(call, signature);

  return signature;
}
