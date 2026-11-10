export type FilterKind = "world" | "repo" | "file";

export type TokenKind = FilterKind | "term";

export type QueryToken = {
  kind: TokenKind;
  value: string;
};

export type EditorState = {
  tokens: QueryToken[];
  pending: FilterKind | null;
  draft: string;
};
