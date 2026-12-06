import type { FilterKind, QueryToken } from "@/shared/types/search";

export const SEARCH_LINE_PARAM = "line";
export const SEARCH_UNUSED_PARAM = "unused";
export const SEARCH_UNUSED_PROD = "prod";

const ALIAS: Record<string, FilterKind> = {
  world: "world",
  индекс: "world",
  индексы: "world",
  repo: "repo",
  репо: "repo",
  репозиторий: "repo",
  file: "file",
  файл: "file",
};

export const PREDICATES: readonly {
  kind: FilterKind;
  label: string;
  hint: string;
  aliases: readonly string[];
}[] = [
  {
    kind: "world",
    label: "индекс:",
    hint: "только индексы",
    aliases: ["world", "индекс", "индексы"],
  },
  {
    kind: "repo",
    label: "репо:",
    hint: "только репозитории",
    aliases: ["repo", "репо", "репозиторий"],
  },
  {
    kind: "file",
    label: "файл:",
    hint: "только файлы",
    aliases: ["file", "файл"],
  },
];

export function filterLabel(kind: FilterKind): string {
  if (kind === "world") {
    return "индекс";
  }

  if (kind === "repo") {
    return "репо";
  }

  return "файл";
}

export function isPredicatePrefix(text: string): boolean {
  const lower = text.trim().toLowerCase();

  if (!lower) {
    return false;
  }

  return PREDICATES.some((predicate) => {
    return predicate.aliases.some((alias) => alias.startsWith(lower));
  });
}

export function takePredicate(
  text: string,
): { kind: FilterKind; rest: string } | null {
  const match = /^([^\s:]+)\s*:\s*(.*)$/.exec(text);

  if (!match?.[1]) {
    return null;
  }

  const kind = ALIAS[match[1].toLowerCase()];

  if (!kind) {
    return null;
  }

  return {
    kind,
    rest: match[2] ?? "",
  };
}

export function parseQuery(text: string): QueryToken[] {
  const tokens: QueryToken[] = [];
  const parts = text.match(/(?:[^\s"]|"(?:\\.|[^"\\])*"|")+/g) ?? [];

  for (const part of parts) {
    const started = takePredicate(part);

    if (started?.rest) {
      tokens.push({
        kind: started.kind,
        value: parseValue(started.rest),
      });

      continue;
    }

    if (started) {
      continue;
    }

    tokens.push({
      kind: "term",
      value: parseValue(part),
    });
  }

  return dedupe(tokens);
}

export function serializeQuery(tokens: readonly QueryToken[]): string {
  return tokens
    .map((token) => {
      const quoted =
        /[\s"\\]/.test(token.value) ||
        (token.kind === "term" && takePredicate(token.value) !== null);

      const value = quoted ? JSON.stringify(token.value) : token.value;

      if (token.kind === "term") {
        return value;
      }

      return `${token.kind}:${value}`;
    })
    .join(" ");
}

function parseValue(value: string): string {
  if (!value.startsWith('"') || !value.endsWith('"')) {
    return value;
  }

  try {
    const parsed: unknown = JSON.parse(value);

    return typeof parsed === "string" ? parsed : value;
  }

  catch {
    // Невалидные строки в кавычках ищем буквально.
    return value;
  }
}

export function worldFromQuery(text: string): string {
  const worlds = parseQuery(text).filter((token) => token.kind === "world");

  if (worlds.length !== 1) {
    return "";
  }

  return worlds[0]?.value ?? "";
}

export function addToken(
  tokens: readonly QueryToken[],
  token: QueryToken,
): QueryToken[] {
  const exists = tokens.some((item) => {
    return item.kind === token.kind && item.value === token.value;
  });

  if (exists) {
    return [...tokens];
  }

  return [...tokens, token];
}

type SearchFileLocation = { world: string; repo: string; path: string };

function fileScopeTokens(hit: SearchFileLocation): QueryToken[] {
  return [
    { kind: "world", value: hit.world },
    { kind: "repo", value: hit.repo },
    { kind: "file", value: hit.path },
  ];
}

export function searchOpensFile(
  tokens: readonly QueryToken[],
  file: SearchFileLocation,
): boolean {
  return fileScopeTokens(file).every((scope) =>
    tokens.some(
      (token) => token.kind === scope.kind && token.value === scope.value,
    ),
  );
}

function tokensForFile(
  tokens: readonly QueryToken[],
  hit: SearchFileLocation,
): QueryToken[] {
  const location = fileScopeTokens(hit);

  const rest = tokens.filter((token) => {
    if (token.kind === "file") {
      return false;
    }

    return !location.some((item) => {
      return item.kind === token.kind && item.value === token.value;
    });
  });

  return [...location, ...rest];
}

export function hrefForHit(
  tokens: readonly QueryToken[],
  hit: SearchFileLocation & { line: number },
  unused = false,
): string {
  const params = new URLSearchParams();

  params.set("q", serializeQuery(tokensForFile(tokens, hit)));
  params.set(SEARCH_LINE_PARAM, String(hit.line));

  if (unused) {
    params.set(SEARCH_UNUSED_PARAM, SEARCH_UNUSED_PROD);
  }

  return `/find?${params.toString()}`;
}

function dedupe(tokens: QueryToken[]): QueryToken[] {
  const next: QueryToken[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    const key = `${token.kind}\0${token.value}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    next.push(token);
  }

  return next;
}
