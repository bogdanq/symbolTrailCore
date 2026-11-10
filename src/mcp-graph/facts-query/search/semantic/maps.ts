/** Семантическая выборка по загруженным чанкам с сохранением владельцев. */
import type { Chunk } from "../../../../code-index/chunk";
import { rankChunks } from "../../../chunk-rank";
import type {
  GraphData,
  LoadedIndex,
  QuerySource,
  ResolvePointsQuery,
  SearchEnvelope,
} from "../../../types";
import { emptyHits, filterTestFiles, graphsForRepo } from "../../shared";
import { searchFileOk } from "../collect";
import { finishOrEmpty } from "../finish";
import { hitFromSemanticChunk, type SemanticSelection } from "./model";

export async function resolveSemanticMaps(
  src: QuerySource,
  index: LoadedIndex,
  q: ResolvePointsQuery,
  selection: SemanticSelection,
): Promise<SearchEnvelope> {
  const { phrase, repo, filePattern, langPattern } = selection;

  const owner = new Map<Chunk, GraphData>();
  const candidates: Chunk[] = [];

  for (const graph of graphsForRepo(index, repo)) {
    for (const c of graph.chunkMap?.chunks ?? []) {
      if (
        !searchFileOk(
          graph,
          c.file,
          filePattern,
          langPattern,
        )
      )
        continue;

      owner.set(c, graph);
      candidates.push(c);
    }
  }

  if (candidates.length === 0) return emptyHits("no-semantic");

  const kept = filterTestFiles(
    src,
    q,
    candidates.map((c) => ({
      file: c.file,
      repo: owner.get(c)?.repo,
      chunk: c,
    })),
  );

  const ranked = await rankChunks(
    kept.map((row) => row.chunk),
    phrase,
  );

  return finishOrEmpty(
    src,
    q,
    ranked.map((row) => hitFromSemanticChunk(owner.get(row.chunk)!, row.chunk)),
    "no-semantic",
  );
}
