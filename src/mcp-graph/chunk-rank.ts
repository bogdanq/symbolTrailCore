/** Семантический поиск по сохранённым векторам чанков без текстовых эвристик. */
import { embed, type Chunk } from "../code-index/chunk";

export function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;

  for (let i = 0; i < n; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }

  if (na === 0 || nb === 0) return 0;

  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export type RankedChunk = { chunk: Chunk; score: number };

/** Отсутствующие векторы строятся при индексации, а не во время поиска. */
export async function rankChunks(
  chunks: Chunk[],
  phrase: string,
): Promise<RankedChunk[]> {
  if (!phrase.trim()) return [];

  const candidates = chunks.filter(
    (chunk): chunk is Chunk & { embedding: number[] } =>
      Boolean(chunk.embedding?.length),
  );

  if (candidates.length === 0) return [];

  const query = await embed(phrase, { query: true });

  const ranked = candidates.map((chunk) => ({
    chunk,
    score: cosine(query, chunk.embedding),
  }));

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;

    if (a.chunk.file !== b.chunk.file)
      return a.chunk.file.localeCompare(b.chunk.file);

    return a.chunk.line - b.chunk.line;
  });

  return ranked;
}
