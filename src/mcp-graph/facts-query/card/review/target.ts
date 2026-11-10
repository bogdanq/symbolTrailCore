import { callableDeclsByTargets } from "../../../store/index.ts";
import type { Fact } from "../../../../code-index/fact-graph";
import type { FactSite, QuerySource, SearchHit } from "../../../types.ts";
import { isOwner } from "./span.ts";

export type ReviewTarget = { fact: Fact; file: string; repo?: string };

export function siteFromHit(hit: SearchHit): FactSite {
  const role = hit.role === "export" || hit.role === "file" ? "decl" : hit.role;

  const site: FactSite = {
    file: hit.file,
    role,
    name: hit.name,
    line: hit.line,
    name_start: hit.name_start,
    name_end: hit.name_end,
    call_start: hit.call_start,
    call_end: hit.call_end,
  };

  if (hit.symbol) site.symbol = hit.symbol;

  if (hit.repo) site.repo = hit.repo;

  return site;
}

export function headerOf(
  src: QuerySource,
  decls: ReadonlyMap<string, Fact>,
  target: ReviewTarget,
  site: FactSite,
): ReviewTarget {
  const symbol = site.origin?.symbol;
  const repo = site.origin?.repo ?? site.repo ?? target.repo;

  if (!symbol || (symbol === target.fact.symbol && repo === target.repo))
    return target;

  const local = repo === target.repo ? decls.get(symbol) : undefined;

  if (local && isOwner(local)) return { ...target, fact: local };

  const hit = callableDeclsByTargets(src, [{ symbol, repo }])[0];

  if (hit && isOwner(hit.fact))
    return { fact: hit.fact, file: hit.file, repo: hit.repo ?? repo };

  return target;
}
