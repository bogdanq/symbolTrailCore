/** Пакет символов одного файла; неподдержанный ответ оставляет вызывающему точечный fallback. */
import {
  getTokenAtPosition,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import type { Checker, Program, Symbol } from "../../../ts-runtime/sync.ts";

/** Реальные удалённые узлы обходят повторный поиск позиции на стороне TS. */
function symbolsAtNodes(
  checker: Checker,
  program: Program,
  absPath: string,
  positions: number[],
): (Symbol | undefined)[] | undefined {
  try {
    const source = program.getSourceFile(absPath);

    if (!source) return undefined;

    const nodes: TsNode[] = [];

    for (const position of positions) {
      if (!Number.isInteger(position) || position < 0 || position >= source.end)
        return undefined;

      const token = getTokenAtPosition(source, position);

      if (token.getStart(source) > position || position >= token.end)
        return undefined;

      nodes.push(token);
    }

    // API проверяет все RemoteNode до отправки; синтетический токен включает fallback.
    const raw = checker.getSymbolAtLocation(nodes);

    return Array.isArray(raw) && raw.length === positions.length
      ? raw
      : undefined;
  }

  catch {
    return undefined;
  }
}

export function symbolsAt(
  checker: Checker,
  absPath: string,
  positions: number[],
  program?: Program,
): (Symbol | undefined)[] | undefined {
  const indexes = new Map<number, number>();
  const unique: number[] = [];

  for (const pos of positions) {
    if (indexes.has(pos)) continue;

    indexes.set(pos, unique.length);
    unique.push(pos);
  }

  try {
    const raw =
      (program
        ? symbolsAtNodes(
            checker,
            program,
            absPath,
            unique,
          )
        : undefined) ?? checker.getSymbolAtPosition(absPath, unique);

    if (!Array.isArray(raw) || raw.length !== unique.length) return undefined;

    return unique.length === positions.length
      ? raw
      : positions.map((pos) => raw[indexes.get(pos)!]);
  }

  catch {
    return undefined;
  }
}
