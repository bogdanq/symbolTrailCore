export type SqlChunkRow = {
  repo: string;
  file: string;
  symbol: string | null;
  line: number;
  text: string;
  score: number;
};
