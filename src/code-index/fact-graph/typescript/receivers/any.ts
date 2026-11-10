/** Пакетная проверка any-получателей без предположений об origin. */
import type { Node as TsNode, SourceFile } from "../../../ts-runtime/ast.ts";
import {
  getTouchingPropertyName,
  isPropertyAccessExpression,
} from "../../../ts-runtime/ast.ts";
import {
  TypeFlags,
  type Checker,
  type Type,
} from "../../../ts-runtime/sync.ts";
import type { Fact, FactsMap } from "../../model/types.ts";
import type { Node } from "../../../file-graph/types.ts";
import { factPosition } from "../session/queries.ts";
import { needsOrigin } from "../../resolution/holes.ts";
import type { TscSession } from "../../semantic/session.ts";
import { originFiles } from "../../resolution/paths.ts";

function receiverFacts(
  session: TscSession,
  file: Node,
  facts: Fact[],
): Map<TsNode, Fact[]> {
  const receivers = new Map<TsNode, Fact[]>();
  let source: SourceFile | undefined;

  for (const fact of facts) {
    if (!needsOrigin(fact) || fact.likely || !fact.object) continue;

    const pos = factPosition(
      session,
      file.id,
      fact,
    );

    if (pos == null) continue;

    source ??= session.project.program.getSourceFile(file.absPath);

    if (!source) break;

    try {
      const parent = getTouchingPropertyName(source, pos).parent;

      if (!parent || !isPropertyAccessExpression(parent)) continue;

      const group = receivers.get(parent.expression) ?? [];
      group.push(fact);
      receivers.set(parent.expression, group);
    }

    catch {
      /* Одна ошибочная позиция не отменяет остальные. */
    }
  }

  return receivers;
}

function receiverTypes(
  checker: Checker,
  nodes: TsNode[],
): (Type | undefined)[] {
  try {
    return checker.getTypeAtLocation(nodes);
  }

  catch {
    // Сбой пакетного API не отменяет типы успешно разрешённых узлов.
    return nodes.map((node) => {
      try {
        return checker.getTypeAtLocation(node);
      }

      catch {
        return undefined;
      }
    });
  }
}

/** `m.foo()` при типе `m` = any: пакет на файл, без выдуманного origin. */
export function anyReceiverFacts(
  session: TscSession,
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  ids?: ReadonlySet<string>,
): Set<Fact> {
  const result = new Set<Fact>();

  for (const file of originFiles(fileMap, ids)) {
    const receivers = receiverFacts(
      session,
      file,
      factsMap[file.id]?.facts ?? [],
    );

    if (receivers.size === 0) continue;

    const nodes = [...receivers.keys()];
    const types = receiverTypes(session.project.checker, nodes);

    for (let i = 0; i < nodes.length; i++) {
      const type = types[i];

      if (!type || !(type.flags & TypeFlags.Any)) continue;

      for (const fact of receivers.get(nodes[i]!)!) result.add(fact);
    }
  }

  return result;
}

export function stampLikelyAny(
  session: TscSession,
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  ids?: ReadonlySet<string>,
  receivers = anyReceiverFacts(
    session,
    fileMap,
    factsMap,
    ids,
  ),
) {
  for (const fact of receivers) {
    if (needsOrigin(fact) && !fact.likely && fact.object) fact.likely = "any";
  }
}
