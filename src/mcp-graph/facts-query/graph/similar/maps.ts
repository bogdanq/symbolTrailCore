/** Ранжирование похожих чанков из карт без повторного разрешения имени. */
import { cosine } from "../../../chunk-rank";
import {
  factSiteKey,
  type FactPoint,
  type FactsEnvelope,
  type GraphData,
  type FactsQuery,
  type SimilarHit,
} from "../../../types";
import { filterTestFiles, nameForChunk, stampRepo } from "../../shared";
import { SIMILAR_CAP, sitePointKeys } from "./sites";

function isSelfChunk(
  of: FactPoint,
  chunk: { file: string; symbol?: string },
): boolean {
  if (chunk.file !== of.file) return false;

  if (of.symbol) return chunk.symbol === of.symbol;

  return chunk.symbol == null;
}

function ofChunk(graph: GraphData, of: FactPoint) {
  const chunks = graph.chunkMap?.chunks;

  if (!chunks?.length) return undefined;

  if (of.symbol)
    return chunks.find((c) => c.file === of.file && c.symbol === of.symbol);

  return chunks.find((c) => c.file === of.file && c.symbol == null);
}

export function similarFromMaps(
  graph: GraphData,
  q: FactsQuery,
  env: FactsEnvelope,
): FactsEnvelope {
  const chunks = graph.chunkMap?.chunks;

  if (!chunks?.length) return env;

  const self = ofChunk(graph, env.of!);

  if (!self?.embedding) return env;

  const selfVec = self.embedding;
  const occupied = sitePointKeys(env.sites);
  const ranked: SimilarHit[] = [];

  for (const chunk of chunks) {
    if (isSelfChunk(env.of!, chunk)) continue;

    if (!chunk.embedding) continue;

    const name = nameForChunk(graph, chunk);

    const siteKey = factSiteKey({
      file: chunk.file,
      line: chunk.line,
      role: chunk.symbol ? "decl" : "file",
      name,
      repo: graph.repo,
    });

    if (occupied.has(siteKey)) continue;

    const hit: SimilarHit = {
      file: chunk.file,
      name,
      score: cosine(selfVec, chunk.embedding),
    };

    if (chunk.symbol) hit.symbol = chunk.symbol;

    stampRepo(hit, graph.repo);
    ranked.push(hit);
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;

    return a.file.localeCompare(b.file);
  });

  const sliced = filterTestFiles(
    graph,
    q,
    ranked,
  ).slice(0, SIMILAR_CAP);

  if (sliced.length) env.similar = sliced;

  return env;
}
