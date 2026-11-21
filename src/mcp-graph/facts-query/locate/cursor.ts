/** Курсорная точка: объявление, файловый импорт или явная неоднозначность. */
import type { OutEdge } from "../../../code-index/file-graph";
import { asIndex } from "../../load";
import type { GraphData, QuerySource, SearchHit } from "../../types";
import { hitFromFact, stampRepo } from "../shared";
import { ambiguousAtLine, type Located } from "./errors";
import { declsAtCursor, pickUniqueDecl } from "./pick";

function importAtCursor(edge: OutEdge, line: number, column?: number): boolean {
  if (!edge.sideEffect) return false;

  const range = edge.importRange;

  if (!range) return edge.line === line;

  if (line < range.line || line > range.endLine) return false;

  if (column == null) return true;

  if (line === range.line && column < range.column) return false;

  return line !== range.endLine || column < range.endColumn;
}

/** Цель side-effect импорта берётся из файлового ребра, включая модули без экспортов. */
function locateImportedFile(
  src: QuerySource,
  graph: GraphData,
  fileId: string,
  line: number,
  column?: number,
): Located | undefined {
  const edges =
    graph.fileMap[fileId]?.out.filter((edge) =>
      importAtCursor(
        edge,
        line,
        column,
      ),
    ) ?? [];

  if (edges.length === 0) return undefined;

  const index = asIndex(src);
  const targets = new Map<string, SearchHit>();

  for (const edge of edges) {
    const repo = edge.repo ?? graph.repo;

    const targetGraph = edge.repo
      ? index.graphs.find(
          (candidate) =>
            candidate.repo === edge.repo || candidate.sql?.repo === edge.repo,
        )
      : graph;

    if (!targetGraph?.fileMap[edge.to]) continue;

    targets.set(`${repo ?? ""}\0${edge.to}`, {
      file: edge.to,
      name: edge.to,
      line: 0,
      role: "file",
      ...(repo ? { repo } : {}),
    });
  }

  const hits = [...targets.values()];

  if (hits.length === 0) return undefined;

  if (hits.length > 1) {
    return {
      error: {
        sites: [],
        count: hits.length,
        hits,
        why: { reason: "no-edge" },
        error:
          "Несколько файловых импортов на этой строке — выбери файл из hits",
      },
    };
  }

  const target = hits[0]!;

  return {
    fileId: target.file,
    fact: null,
    name: target.name,
    importedFile: true,
    ...(target.repo ? { repo: target.repo } : {}),
  };
}

function locateAtLine(
  graph: GraphData,
  fileId: string,
  line: number,
  column: number | undefined,
): Located | undefined {
  const atLine = declsAtCursor(
    graph,
    fileId,
    line,
  );

  const picked = pickUniqueDecl(
    atLine,
    column,
    graph.fileMap[fileId]?.absPath ?? null,
  );

  if (picked) {
    return stampRepo(
      { fileId: picked.file, fact: picked.fact, name: picked.fact.name },
      graph.repo,
    );
  }

  if (atLine.length > 1)
    return ambiguousAtLine(
      graph,
      fileId,
      line,
      atLine,
    );

  return undefined;
}

function lineCandidates(located: Located): SearchHit[] {
  if ("error" in located) return located.error.hits ?? [];

  return [
    hitFromFact(
      located.fileId,
      located.fact ?? { name: located.name, role: "file", line: 0 },
      located.repo,
    ),
  ];
}

export function locateAtCursor(
  src: QuerySource,
  graph: GraphData,
  fileId: string,
  line: number,
  column?: number,
): Located | undefined {
  const imported = locateImportedFile(
    src,
    graph,
    fileId,
    line,
    column,
  );

  if (imported && column != null) return imported;

  const atCursor = locateAtLine(
    graph,
    fileId,
    line,
    column,
  );

  if (atCursor && column != null) return atCursor;

  if (atCursor && imported) {
    const hits = [...lineCandidates(atCursor), ...lineCandidates(imported)];

    return {
      error: {
        sites: [],
        count: hits.length,
        hits,
        why: { reason: "no-edge" },
        error:
          "На строке есть объявление и файловый импорт — выбери цель из hits",
      },
    };
  }

  return atCursor ?? imported;
}
