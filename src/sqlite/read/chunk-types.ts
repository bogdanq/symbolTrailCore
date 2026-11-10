/** Адреса и содержимое результатов поиска по чанкам. */
export type ChunkHit = {
  repo: string;
  file: string;
  symbol: string | null;
  line: number;
  text: string;
  distance?: number;
};
