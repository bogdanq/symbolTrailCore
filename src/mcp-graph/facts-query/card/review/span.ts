import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import { declLines } from "../../../store/index.ts";
import type { GraphData } from "../../../types.ts";
import type { DeclRange } from "../../../../sqlite/store.ts";

type RangeReader = (symbol: string) => DeclRange | undefined;

/** Переменная, параметр и структурный объект телом не владеют. Экспорт проверяется отдельно. */
export function isOwner(fact: Fact): boolean {
  return (
    fact.declKind !== "variable" &&
    fact.declKind !== "parameter" &&
    fact.declKind !== "object"
  );
}

/** decl этого файла, чьё имя есть в его `exports` на той же строке. */
export function exportedDecls(
  graph: GraphData,
  file: string,
  decls: Fact[],
): Fact[] {
  const table = graph.fileMap[file]?.exports ?? {};

  return decls.filter((fact) => {
    const site = table[fact.name];

    return site?.file === file && site.line === fact.line;
  });
}

/** При одинаковой ширине сохраняем первое объявление в исходном порядке. */
function narrowestAt(
  facts: Fact[],
  line: number,
  readRange: RangeReader,
): Fact | undefined {
  let best: Fact | undefined;
  let bestWidth = Infinity;

  for (const fact of facts) {
    if (!fact.symbol) continue;

    const span = readRange(fact.symbol);

    if (!span || line < span.line_start || line > span.line_end) continue;

    const width = span.line_end - span.line_start;

    if (width < bestWidth) {
      best = fact;
      bestWidth = width;
    }
  }

  return best;
}

/** Строка ханка попала в экспорт: span, иначе сама строка decl. Локаль внутри функции сюда не входит. */
export function exportAt(
  graph: GraphData,
  exports: Fact[],
  line: number,
  readRange: RangeReader = (symbol) => declLines(graph, symbol),
): Fact | undefined {
  const best = narrowestAt(
    exports,
    line,
    readRange,
  );

  return best ?? exports.find((fact) => fact.line === line);
}

/** Строка в `decl_lines` — самый узкий decl. Нет диапазона — ближайший decl выше, до следующего. */
export function ownerAt(
  graph: GraphData,
  owners: Fact[],
  line: number,
  readRange: RangeReader = (symbol) => declLines(graph, symbol),
): Fact | undefined {
  const best = narrowestAt(
    owners,
    line,
    readRange,
  );

  if (best) return best;

  let hit: Fact | undefined;

  for (const o of owners) {
    if (o.line > line) break;

    if (o.symbol && readRange(o.symbol)) continue;

    hit = o;
  }

  return hit;
}
