import type { Page } from "../common/types";
import type { ChainRow } from "../chain/types";
import type { SourceSlice } from "../source/types";

export type SymbolCommit = {
  sha: string;
  author: string;
  at: string;
  message: string;
  issues: string[];
  nextCursor: string | null;
};

export type SymbolSimilar = {
  id: number;
  file: string;
  symbol: string | null;
  name: string;
  line: number;
  score: number;
};

export type SimilarPage = Page<SymbolSimilar> & { hasVector: boolean };

export type SymbolPlace = {
  id: number;
  position: number;
  nth: number;
  source: SourceSlice | null;
  sourceError: string | null;
  repo: string;
  file: string;
  line: number;
  name: string;
  role: ChainRow["role"];
  args: string[];
};
