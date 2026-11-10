/** Точка в одном снимке. Не usedBy. */
import { fileNear, resolveFileId } from "../../point";
import { declFactBySymbol, exportDeclarationsOf } from "../../store";
import {
  factsFail,
  type FactsQuery,
  type GraphData,
  type QuerySource,
} from "../../types";
import { declsNamed, factsOf, stampRepo } from "../shared";
import { exportDeclaration } from "../../../code-index/fact-graph";
import { ambiguousDecls, stampFail, type Located } from "./errors";
import { ambiguousWithoutLine, preferDecl } from "./pick";
import { locateAtCursor } from "./cursor";
import { locateNamedFile } from "./named-file";

function fileOnlyPoint(graph: GraphData, fileId: string): Located {
  return stampRepo({ fileId, fact: null, name: fileId }, graph.repo);
}

function definingFileOf(
  graph: GraphData,
  fileId: string,
  symbol?: string,
): string {
  const exported = symbol ? graph.fileMap[fileId]?.exports[symbol] : undefined;

  return exported ? exported.file : fileId;
}

function locateInFile(
  src: QuerySource,
  graph: GraphData,
  q: FactsQuery,
  fileId: string,
): Located {
  const symbol = q.symbol;

  const lookupFile = definingFileOf(
    graph,
    fileId,
    symbol,
  );

  if (!symbol) {
    if (q.line != null) {
      const atCursor = locateAtCursor(
        src,
        graph,
        lookupFile,
        q.line,
        q.column,
      );

      if (atCursor) return atCursor;
    }

    return fileOnlyPoint(graph, lookupFile);
  }

  const named = declsNamed(
    graph,
    symbol,
    lookupFile,
    q.line,
  );

  const exported = graph.fileMap[fileId]?.exports[symbol];

  if (exported?.offset != null) {
    const declaration = exportDeclaration(
      exportDeclarationsOf(graph, lookupFile),
      exported,
    );

    if (declaration && (declaration.name !== symbol || named.length === 0))
      return stampRepo(
        { fileId: lookupFile, fact: declaration, name: declaration.name },
        graph.repo,
      );
  }

  if (named.length === 0) {
    const exact = declFactBySymbol(
      graph,
      lookupFile,
      symbol,
    );

    if (exact)
      return stampRepo(
        { fileId: lookupFile, fact: exact, name: exact.name },
        graph.repo,
      );
  }

  if (q.line == null && ambiguousWithoutLine(named)) {
    return ambiguousDecls(
      graph,
      symbol,
      named,
    );
  }

  const hit = preferDecl(
    named,
    q.line,
    q.column,
    graph.fileMap[lookupFile]?.absPath ?? null,
  );

  if (hit)
    return stampRepo(
      { fileId: hit.file, fact: hit.fact, name: symbol },
      graph.repo,
    );

  const any = factsOf(graph, lookupFile).find((fact) => fact.name === symbol);

  return stampRepo(
    { fileId: lookupFile, fact: any ?? null, name: symbol },
    graph.repo,
  );
}

export function locatePointOne(
  src: QuerySource,
  graph: GraphData,
  q: FactsQuery,
): Located {
  let file = q.file;

  if (!file && q.symbol) {
    const target = locateNamedFile(graph, q.symbol);

    if ("located" in target) return target.located;

    file = target.file;
  }

  if (!file) return stampFail(graph, factsFail("Укажи file и/или symbol"));

  const fileId = resolveFileId(graph.fileMap, file);

  if (!fileId) {
    return stampFail(
      graph,
      factsFail(`Файл не найден: ${file}`, {
        near: fileNear(graph.fileMap, file),
      }),
    );
  }

  return locateInFile(
    src,
    graph,
    q,
    fileId,
  );
}
