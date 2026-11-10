/** Разрешение индексных адресов без повторных поисков одной цели. */
import type { Fact } from "../../../../code-index/fact-graph";
import { prefetchDeclarations, type DeclarationAddress } from "../../../store";
import type { FactSite, QuerySource } from "../../../types";
import { calleeText, formatLoc } from "../shared";
import { indexedDeclaration } from "../shared/source";

type Definition = {
  key: string;
  file: string;
  repo?: string;
  fact: Fact;
  via: Set<string>;
  likely: Set<NonNullable<FactSite["likely"]>>;
};

export function definitionKey(
  site: FactSite,
  callerRepo?: string,
): string | undefined {
  const origin = site.origin;

  if (!origin?.symbol) return undefined;

  return JSON.stringify([
    origin.repo ?? site.repo ?? callerRepo,
    origin.file,
    origin.symbol,
  ]);
}

export function resolveDefinitions(
  src: QuerySource,
  sites: FactSite[],
  callerRepo?: string,
): Definition[] {
  const targets: DeclarationAddress[] = [];

  for (const site of sites) {
    if (site.origin?.symbol) {
      targets.push({
        file: site.origin.file,
        symbol: site.origin.symbol,
        repo: site.origin.repo ?? site.repo ?? callerRepo,
      });
    }
  }

  prefetchDeclarations(src, targets);

  const definitions = new Map<string, Definition | undefined>();

  for (const site of sites) {
    const origin = site.origin;
    const key = definitionKey(site, callerRepo);

    if (!origin?.symbol || !key) continue;

    if (!definitions.has(key)) {
      const selected = indexedDeclaration(src, {
        file: origin.file,
        symbol: origin.symbol,
        repo: origin.repo ?? site.repo ?? callerRepo,
      });

      definitions.set(
        key,
        selected
          ? {
              key,
              file: selected.file,
              repo: selected.repo,
              fact: selected.fact,
              via: new Set(),
              likely: new Set(),
            }
          : undefined,
      );
    }

    const definition = definitions.get(key);

    if (definition) {
      const repo = site.repo ?? callerRepo;
      const qualifier = repo && repo !== definition.repo ? ` repo ${repo}` : "";

      definition.via.add(
        `${calleeText(site, false)} ${formatLoc(site.file, site.line ?? "?")}${qualifier}${site.likely ? ` likely ${site.likely}` : ""}`,
      );

      if (site.likely) definition.likely.add(site.likely);
    }
  }

  return [...definitions.values()].filter(
    (target): target is Definition => target !== undefined,
  );
}
