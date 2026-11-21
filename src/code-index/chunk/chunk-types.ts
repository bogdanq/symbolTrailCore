/** Снимок L6 chunk-map. Не колонка embedding на Fact, не kind file-map. */

export type Chunk = {
  file: string;
  /** facts.symbol у decl; нет ключа, если чанк файла без function|class|method|export const */
  symbol?: string;
  line: number;
  span_start: number;
  span_end: number;
  text: string;
  embedding?: number[];
};

export type ChunkMap = {
  chunks: Chunk[];
};
