/** Вложенный anonymous, parameter и variable схлопываются в ближайшую функцию. */
import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import { withQueryRead } from "../../../store/index.ts";
import {
  searchHitKey,
  type QuerySource,
  type SearchHit,
} from "../../../types.ts";
import { hitFromFact } from "../../shared.ts";
import { declarationChainReader } from "./declaration-chains.ts";
import { limitOf } from "../shared/index.ts";

type Lifted = {
  hit: SearchHit;
  show: SearchHit;
  hostKey: string;
  noisy: boolean;
  keyword: boolean;
};

function hostKey(show: SearchHit): string {
  return `${show.repo ?? ""}\0${show.file}\0${show.symbol ?? show.name}`;
}

function nameHasKeyword(name: string, keys: readonly string[]): boolean {
  const lower = name.toLowerCase();

  return keys.some((key) => lower.includes(key));
}

function isLocalKind(fact: Fact): boolean {
  return fact.declKind === "parameter" || fact.declKind === "variable";
}

function showOf(hit: SearchHit, facts: Fact[]): SearchHit {
  const self = facts[0];

  if (!self) return hit;

  const above = facts.slice(1);

  const nestedAnon =
    self.name === "anonymous" ||
    above.some((fact) => fact.name === "anonymous");

  if (!nestedAnon && !isLocalKind(self)) return hit;

  const host = above.find(
    (fact) => fact.name !== "anonymous" && !isLocalKind(fact),
  );

  const target = host ?? (nestedAnon ? above[above.length - 1] : undefined);

  if (!target?.symbol || target.symbol === hit.symbol) return hit;

  return hitFromFact(
    hit.file,
    {
      line: target.line,
      role: "decl",
      name: target.name,
      symbol: target.symbol,
    },
    hit.repo,
  );
}

/**
 * Anonymous, decl внутри него, parameter и variable заменяются ближайшей функцией.
 * Тип, функция и класс остаются. Имя с ключевым словом остаётся, пока таких имён
 * под функцией не больше `FIND_ANON`.
 */
export function liftAnonymousHits(
  src: QuerySource,
  hits: SearchHit[],
  keys: string[],
): { hits: SearchHit[]; liftedFiles: Set<string> } {
  return withQueryRead(() =>
    liftHits(
      src,
      hits,
      keys,
    ),
  );
}

function liftHits(
  src: QuerySource,
  hits: SearchHit[],
  keys: string[],
): { hits: SearchHit[]; liftedFiles: Set<string> } {
  const lowered = keys
    .map((key) => key.toLowerCase())
    .filter((key) => key.length > 0);

  const chain = declarationChainReader(src, hits);

  const rows: Lifted[] = hits.map((hit) => {
    const facts = chain(hit);
    const show = showOf(hit, facts);
    const noisy = show.symbol !== hit.symbol || hit.name === "anonymous";

    return {
      hit,
      show,
      hostKey: hostKey(show),
      noisy,
      keyword: nameHasKeyword(hit.name, lowered),
    };
  });

  const keywordCount = new Map<string, number>();

  for (const row of rows) {
    if (!row.noisy || !row.keyword) continue;

    keywordCount.set(row.hostKey, (keywordCount.get(row.hostKey) ?? 0) + 1);
  }

  const out: SearchHit[] = [];
  const liftedFiles = new Set<string>();
  const seen = new Set<string>();

  for (const row of rows) {
    const crowded =
      (keywordCount.get(row.hostKey) ?? 0) > limitOf(src, "FIND_ANON");

    const pick = row.noisy && (!row.keyword || crowded) ? row.show : row.hit;

    if (pick !== row.hit) liftedFiles.add(pick.file);

    const key = searchHitKey(pick);

    if (seen.has(key)) continue;

    seen.add(key);
    out.push(pick);
  }

  return { hits: out, liftedFiles };
}
