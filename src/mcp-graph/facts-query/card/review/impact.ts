/** Внешние места использования изменённых и удалённых объявлений. */
import type { Fact } from "../../../../code-index/fact-graph";
import { searchQuery } from "../../search/index.ts";
import { factsOf } from "../../shared.ts";
import { CARD_ALL } from "../shared/limits.ts";
import type { GraphData, QuerySource } from "../../../types.ts";
import { introducedName, isDeclDeleted, removedDecls } from "./decl.ts";
import { reviewQuery } from "./query.ts";
import { headerOf, siteFromHit } from "./target.ts";
import { changedDeclarations } from "./changes.ts";
import { impactCollector, type ImpactGroup } from "./impact-collector.ts";
import type { Hunk } from "./model.ts";

type ImpactScope = {
  file: string;
  graph: GraphData;
  hunks: Hunk[];
  repo?: string;
  contains: (target: { file: string; repo?: string }) => boolean;
};

export function reviewImpact(
  src: QuerySource,
  scope: ImpactScope,
): ImpactGroup[] {
  const { file, graph, hunks, repo, contains } = scope;

  const decls = factsOf(graph, file).filter((fact) => fact.role === "decl");

  const declarations = new Map<string, Fact>();

  for (const fact of decls) {
    if (fact.symbol && !declarations.has(fact.symbol))
      declarations.set(fact.symbol, fact);
  }

  const collector = impactCollector();

  for (const fact of changedDeclarations(
    graph,
    file,
    hunks,
    decls,
  )) {
    const env = reviewQuery.graphQuery(src, {
      file,
      symbol: fact.name,
      line: fact.line,
      repo,
      include: ["test"],
    });

    const keepImports =
      isDeclDeleted(fact, hunks) || introducedName(fact, hunks);

    for (const site of env.sites) {
      if (!("file" in site)) continue;

      if (contains(site)) continue;

      if (site.role === "import" && !keepImports) continue;

      if (!collector.take(site)) continue;

      const head = headerOf(
        src,
        declarations,
        { fact, file, repo },
        site,
      );

      collector.add(head, site);
    }
  }

  for (const gone of removedDecls(hunks, decls)) {
    const env = searchQuery(src, { name: gone.name, limit: CARD_ALL });

    const fact: Fact = {
      role: "decl",
      name: gone.name,
      symbol: `${file}///${gone.name}/function`,
      line: gone.line,
    };

    for (const hit of env.hits) {
      if (contains(hit)) continue;

      const site = siteFromHit(hit);

      if (!collector.take(site)) continue;

      collector.add({ fact, file, repo }, site);
    }
  }

  return [...collector.groups.values()];
}
