/** Выбор файла по имени: экспорты имеют приоритет над локальными объявлениями. */
import { definingFiles } from "../../point";
import { factsFail, type GraphData, type SearchHit } from "../../types";
import { declsNamed, stampRepo } from "../shared";
import {
  ambiguous,
  ambiguousExports,
  hitsFromDecls,
  stampFail,
  type Located,
} from "./errors";

type NamedFile = { file: string } | { located: Located };

function exportNear(graph: GraphData, symbol: string) {
  const needle = symbol.toLowerCase();

  return Object.values(graph.fileMap)
    .flatMap((n) =>
      Object.keys(n.exports)
        .filter((name) => name.toLowerCase().includes(needle))
        .map((name) => ({ file: n.id, name })),
    )
    .slice(0, 5);
}

function hitsForDefiningFiles(
  graph: GraphData,
  symbol: string,
  files: string[],
): SearchHit[] {
  const rows = files.flatMap((file) =>
    declsNamed(
      graph,
      symbol,
      file,
    ),
  );

  if (rows.length) return hitsFromDecls(rows);

  return files.map((file) =>
    stampRepo(
      {
        file,
        line: graph.fileMap[file]?.exports[symbol]?.line ?? 0,
        role: "decl" as const,
        name: symbol,
        symbol: `${file}///${symbol}/function`,
      },
      graph.repo,
    ),
  );
}

export function locateNamedFile(graph: GraphData, symbol: string): NamedFile {
  const exports = definingFiles(graph.fileMap, symbol);

  if (exports.length === 1) return { file: exports[0]! };

  if (exports.length > 1) {
    const hits = hitsForDefiningFiles(
      graph,
      symbol,
      exports,
    );

    return {
      located: ambiguousExports(
        graph,
        stampRepo(
          {
            file: exports[0]!,
            name: symbol,
            role: "decl",
            line: hits[0]?.line ?? 0,
          },
          graph.repo,
        ),
        hits,
      ),
    };
  }

  const decls = declsNamed(graph, symbol);
  const files = [...new Set(decls.map((d) => d.file))];

  if (files.length === 1) return { file: files[0]! };

  if (files.length > 1) {
    return {
      located: ambiguous(
        graph,
        symbol,
        decls,
      ),
    };
  }

  return {
    located: stampFail(
      graph,
      factsFail(`Экспорт не найден: ${symbol}`, {
        why: { reason: "no-name" },
        near: exportNear(graph, symbol),
      }),
    ),
  };
}
