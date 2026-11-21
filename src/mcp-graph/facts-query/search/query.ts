/** search. Не graph sites. */
import { asIndex } from "../../load";
import { exactFileToken, parseQuery } from "../../parse-query";
import { resolveFileId } from "../../point";
import type {
  LoadedIndex,
  QuerySource,
  SearchEnvelope,
  SearchHit,
  SearchQuery,
} from "../../types";
import { finishSearchHits, graphsForRepo } from "../shared";
import { collectFactHits } from "./collect";
import { searchImportHits } from "./import-hits";

type FileOk = (file: string, repo?: string) => boolean;

function readSearchName(q: SearchQuery): {
  name?: string;
  file?: string;
  repo?: string;
} {
  let name = q.name?.trim();
  let file = q.file;
  let repo = q.repo;

  if (!q.query) return { name, file, repo };

  const parsed = parseQuery(q.query);

  if (!name && parsed.symbol) name = parsed.symbol;

  if (!file) file = exactFileToken(parsed.file);

  if (!repo && parsed.repo) repo = parsed.repo;

  return { name, file, repo };
}

function collectNamedFacts(
  index: LoadedIndex,
  name: string,
  file: string | undefined,
  repo: string | undefined,
  seen: Set<string>,
): { hits: SearchHit[]; fileResolved: boolean } {
  const hits: SearchHit[] = [];
  let fileResolved = !file;

  for (const graph of graphsForRepo(index, repo)) {
    const fileId = file ? resolveFileId(graph.fileMap, file) : null;

    if (file && !fileId) continue;

    if (file) fileResolved = true;

    hits.push(
      ...collectFactHits(
        graph,
        seen,
        (factFile, fact) =>
          (!fileId || factFile === fileId) && fact.name === name,
        { name, fileId: fileId ?? undefined },
      ),
    );
  }

  return { hits, fileResolved };
}

function matchesResolvedFile(
  index: LoadedIndex,
  file: string,
  repo: string | undefined,
): FileOk {
  return (hitFile, hitRepo) =>
    graphsForRepo(index, hitRepo ?? repo).some((graph) => {
      const id = resolveFileId(graph.fileMap, file);

      return Boolean(id) && hitFile === id;
    });
}

export function searchQuery(src: QuerySource, q: SearchQuery): SearchEnvelope {
  const index = asIndex(src);
  const { name, file, repo } = readSearchName(q);

  if (!name) return { hits: [], count: 0, error: "Укажи name" };

  const seen = new Set<string>();

  const { hits, fileResolved } = collectNamedFacts(
    index,
    name,
    file,
    repo,
    seen,
  );

  hits.push(
    ...searchImportHits(
      index,
      name,
      seen,
      {
        repo,
        ...(file
          ? {
              fileOk: matchesResolvedFile(
                index,
                file,
                repo,
              ),
            }
          : {}),
      },
    ),
  );

  if (file && !fileResolved)
    return { hits: [], count: 0, error: "Нет такого file" };

  return finishSearchHits(
    index,
    q,
    hits,
    "no-name",
  );
}
