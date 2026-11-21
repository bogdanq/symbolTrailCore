/** Сбор search hits по фактам одного снимка. */
import { filePatternMatches, langToFilePattern } from "../../parse-query";
import { resolveFileId } from "../../point";
import { factsByName } from "../../store";
import { searchHitKey, type GraphData, type SearchHit } from "../../types";
import { allFacts, hitFromFact } from "../shared";

export function searchFileOk(
  graph: GraphData,
  fileId: string,
  filePattern?: string,
  langPattern?: string,
): boolean {
  if (filePattern) {
    const exact = resolveFileId(graph.fileMap, filePattern);

    if (exact) {
      if (fileId !== exact) return false;
    }

    else if (!filePatternMatches(fileId, filePattern)) {
      return false;
    }
  }

  if (langPattern && !filePatternMatches(fileId, langPattern)) return false;

  return true;
}

export function collectFactHits(
  graph: GraphData,
  seen: Set<string>,
  match: (file: string, fact: { name: string }) => boolean,
  opts?: { name?: string; fileId?: string },
): SearchHit[] {
  const hits: SearchHit[] = [];

  const rows = opts?.name
    ? factsByName(
        graph,
        opts.name,
        opts.fileId,
      )
    : allFacts(graph);

  for (const { file, fact } of rows) {
    if (!match(file, fact)) continue;

    const hit = hitFromFact(
      file,
      fact,
      graph.repo,
    );

    const key = searchHitKey(hit);

    if (seen.has(key)) continue;

    seen.add(key);
    hits.push(hit);
  }

  return hits;
}

export { langToFilePattern };
