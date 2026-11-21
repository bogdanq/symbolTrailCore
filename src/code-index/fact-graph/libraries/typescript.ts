/** Внешние цели TypeScript и подписи вызовов; стандартная библиотека исключается. */
import { SyntaxKind, type Node as TsNode } from "../../ts-runtime/ast.ts";
import type { NodeHandle, Symbol } from "../../ts-runtime/sync.ts";
import type { Fact, FactsMap, LibCard } from "../model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import {
  callAtPosition,
  resolvedSignatureOf,
  standardLibraryCalls,
} from "../typescript/session/queries.ts";
import { exportName, headerLine, takeLib } from "./cards.ts";
import { libraryIdentity, type PackageIdentities } from "./identity.ts";
import { originFileOfAbs, type TscSession } from "../semantic/session.ts";
import { createSessionMemo } from "../semantic/memo.ts";

const metadataFor = createSessionMemo(() => ({
  packages: new Map() as PackageIdentities,
  headers: new WeakMap<TsNode, string | undefined>(),
  standardCalls: new WeakMap<Symbol, boolean>(),
}));

/** Callable-поля могут получать внешние сигнатуры через слияние их типа. */
const STANDARD_CALL_DECLARATIONS = new Set([
  SyntaxKind.FunctionDeclaration,
  SyntaxKind.MethodDeclaration,
  SyntaxKind.MethodSignature,
]);

function isStandardCall(session: TscSession, symbol: Symbol): boolean {
  const { standardCalls } = metadataFor(session);
  const cached = standardCalls.get(symbol);

  if (cached !== undefined) return cached;

  const declarations = symbol.declarations;

  const standard =
    declarations.length > 0 &&
    declarations.every(
      (handle) =>
        STANDARD_CALL_DECLARATIONS.has(handle.kind) &&
        session.project.program.getSourceFileMetadata(handle.path)
          ?.isDefaultLibrary === true &&
        !originFileOfAbs(
          session,
          {},
          handle.path,
        ),
    );

  standardCalls.set(symbol, standard);

  return standard;
}

/** Чистые карточки объявления и его сигнатур; реестр заполняется при штампе. */
export function libCardsForHandle(
  session: TscSession,
  symbol: Symbol,
  handle: NodeHandle,
  call = false,
): (LibCard | undefined)[] {
  const node = nodeOutsideIndex(session, handle);

  if (!node) return [];

  const signatures =
    call &&
    (node.kind === SyntaxKind.PropertySignature ||
      node.kind === SyntaxKind.PropertyDeclaration ||
      node.kind === SyntaxKind.VariableDeclaration)
      ? session.project.checker.getTypeAtLocation(node).raw.getCallSignatures()
      : [];

  if (signatures.length > 0)
    return signatures.map((signature) =>
      signature.declaration
        ? libCardForNode(
            session,
            signature.declaration,
            symbol,
            true,
            node,
          )
        : undefined,
    );

  return [
    libCardForNode(
      session,
      node,
      symbol,
      call,
    ),
  ];
}

function libCardForNode(
  session: TscSession,
  node: TsNode,
  symbol: Symbol,
  call = false,
  owner = node,
): LibCard | undefined {
  if (session.project.program.isSourceFileDefaultLibrary(node.getSourceFile()))
    return undefined;

  const identity = libraryIdentity(
    owner,
    symbol,
    metadataFor(session).packages,
  );

  const name = exportName(owner, symbol);

  if (!identity || !name) return undefined;

  const { headers } = metadataFor(session);

  if (call && !headers.has(node)) headers.set(node, headerLine(node));

  const signature = call ? headers.get(node) : undefined;

  return {
    ...identity,
    name,
    ...(signature ? { signature } : {}),
  };
}

function nodeOutsideIndex(
  session: TscSession,
  handle: NodeHandle | undefined,
): TsNode | undefined {
  const node = handle?.resolve(session.project);

  if (!node) return undefined;

  const indexed = originFileOfAbs(
    session,
    {},
    node.getSourceFile().fileName,
  );

  if (indexed) return undefined;

  return node;
}

/** Узел перегрузки, которую чекер выбрал для этого вызова. Иначе первая декларация вне снимка. */
function signatureNode(
  session: TscSession,
  file: Node,
  pos: number,
  symbol: Symbol,
): TsNode | undefined {
  const fallback = symbol.valueDeclaration ?? symbol.declarations[0];

  const call = callAtPosition(
    session,
    file.absPath,
    pos,
  );

  const overload = call
    ? resolvedSignatureOf(session, call)?.declaration
    : undefined;

  const selected = overload ?? fallback;

  if (
    selected &&
    !originFileOfAbs(
      session,
      {},
      selected.path,
    ) &&
    session.project.program.getSourceFileMetadata(selected.path)
      ?.isDefaultLibrary
  )
    return undefined;

  const outside = nodeOutsideIndex(session, overload ?? fallback);

  if (outside) return outside;

  return nodeOutsideIndex(session, fallback);
}

/** Сохраняет библиотечную цель независимо от роли; вызов дополняет выбранной подписью. */
export function stampLibTarget(
  session: TscSession,
  factsMap: FactsMap,
  file: Node,
  fact: Fact,
  pos: number,
  symbol: Symbol,
) {
  if (fact.role === "call" && isStandardCall(session, symbol)) {
    const call = callAtPosition(
      session,
      file.absPath,
      pos,
    );

    if (
      call &&
      fact.call_start === call.getStart() &&
      fact.call_end === call.end
    )
      standardLibraryCalls(session).add(call);

    return;
  }

  const node =
    fact.role === "call"
      ? signatureNode(
          session,
          file,
          pos,
          symbol,
        )
      : nodeOutsideIndex(
          session,
          symbol.valueDeclaration ?? symbol.declarations[0],
        );

  if (!node) return;

  const target = libCardForNode(
    session,
    node,
    symbol,
    fact.role === "call",
    nodeOutsideIndex(
      session,
      symbol.valueDeclaration ?? symbol.declarations[0],
    ) ?? node,
  );

  if (target) fact.lib = takeLib(factsMap, target);
}
