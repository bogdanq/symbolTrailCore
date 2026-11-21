/** Снимок L4 git-map / L5 issue-map. Не колонки Fact/Node. */

export type GitCommit = {
  author: string;
  at: string;
  message: string;
};

export type BlameRange = {
  start: number;
  end: number;
  sha: string;
};

export type DeclLines = {
  file: string;
  symbol: string;
  line_start: number;
  line_end: number;
};

export type ShaPoint = {
  file: string;
  symbol: string;
};

export type GitMap = {
  commits: Record<string, GitCommit>;
  blame: Record<string, BlameRange[]>;
  decl_lines: Record<string, DeclLines>;
  sha_points: Record<string, ShaPoint[]>;
};

export type Issue = {
  id: string;
  title: string;
  status: string;
  url: string;
};

/** Шаблон в `.SymbolTrail/index-roots.json`: одна группа захвата, `{id}` в url. */
export type IssueTemplate = {
  re: string;
  url: string;
};

export type IssueMap = {
  issues: Record<string, Issue>;
  /** sha → id в порядке появления в message */
  commit_issue: Record<string, string[]>;
};
