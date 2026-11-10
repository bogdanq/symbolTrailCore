/** Строка фильтров → file / symbol / lang / repo. `symbol:foo file:ts$ repo:ui`. */
export type ParsedQuery = {
  symbol?: string;
  file?: string;
  lang?: string;
  repo?: string;
};

/** resolve({ q }): file:/lang:/repo:; остаток — фраза. */
export type SemanticQueryParts = {
  phrase: string;
  file?: string;
  lang?: string;
  repo?: string;
};

const LANG_FILE: Record<string, string> = {
  typescript: "ts$",
  ts: "ts$",
  javascript: "js$",
  js: "js$",
  tsx: "tsx$",
  jsx: "jsx$",
};

function eachQueryToken(
  raw: string,
  onPlain: (token: string) => void,
  onKeyed: (key: string, value: string, token: string) => void,
): void {
  for (const token of raw.trim().split(/\s+/).filter(Boolean)) {
    const colon = token.indexOf(":");
    if (colon <= 0) {
      onPlain(token);
      continue;
    }
    const key = token.slice(0, colon).toLowerCase();
    const value = token.slice(colon + 1);
    if (!value) continue;
    onKeyed(key, value, token);
  }
}

export function parseQuery(raw: string): ParsedQuery {
  const out: ParsedQuery = {};
  eachQueryToken(
    raw,
    (token) => {
      if (!out.symbol) out.symbol = token;
    },
    (key, value) => {
      if (key === "symbol" || key === "name") out.symbol = value;
      else if (key === "file") out.file = value;
      else if (key === "lang") out.lang = value;
      else if (key === "repo") out.repo = value;
    },
  );
  return out;
}

export function splitSemanticQuery(raw: string): SemanticQueryParts {
  const rest: string[] = [];
  let file: string | undefined;
  let lang: string | undefined;
  let repo: string | undefined;
  eachQueryToken(
    raw,
    (token) => rest.push(token),
    (key, value, token) => {
      if (key === "file") file = value;
      else if (key === "lang") lang = value;
      else if (key === "repo") repo = value;
      else if (key === "symbol" || key === "name") rest.push(value);
      else rest.push(token);
    },
  );
  const out: SemanticQueryParts = { phrase: rest.join(" ") };
  if (file) out.file = file;
  if (lang) out.lang = lang;
  if (repo) out.repo = repo;
  return out;
}

const FILE_GLOB = /[$*?+[\]()|^]/;

/** `file:a.js` — id; `file:ts$` — не подставлять в Point.file. */
export function exactFileToken(file?: string): string | undefined {
  if (!file || FILE_GLOB.test(file)) return undefined;
  return file;
}

export function langToFilePattern(lang?: string): string | undefined {
  if (!lang) return undefined;
  return LANG_FILE[lang.toLowerCase()];
}

export function filePatternMatches(fileId: string, pattern: string): boolean {
  try {
    return new RegExp(pattern).test(fileId);
  } catch {
    return fileId.includes(pattern);
  }
}
