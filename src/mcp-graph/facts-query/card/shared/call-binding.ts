import { asIndex } from "../../../load.ts";
import { absOf } from "../../../point.ts";
import { identColumn } from "../../../snippet.ts";
import {
  prefetchDeclarations,
  type DeclarationAddress,
} from "../../../store/index.ts";
import type { FactSite, QuerySource } from "../../../types.ts";
import { graphForRow } from "../../shared.ts";
import { formatLoc } from "./column.ts";
import { indexedDeclaration, sourceCovered } from "./source.ts";
import type { RepoSection } from "./repo.ts";

type Target = { file: string; symbol?: string; repo?: string };
type BindingContext = { known?: readonly Target[]; repo?: string };

function keyOf(target: Target, repo?: string): string {
  return JSON.stringify([target.repo ?? repo, target.file, target.symbol]);
}

/** Только новые адреса привязок выбранных вызовов; тела и повторные адреса не добавляются. */
export function callBindingSections(
  src: QuerySource,
  sites: readonly FactSite[],
  context: BindingContext = {},
): RepoSection[] {
  const seen = new Set(
    (context.known ?? []).map((target) => keyOf(target, context.repo)),
  );

  const sections: RepoSection[] = [];
  const index = asIndex(src);
  const targets: DeclarationAddress[] = [];

  for (const site of sites) {
    if (site.role !== "call" || !site.binding) continue;

    const target = {
      ...site.binding,
      repo: site.binding.repo ?? site.repo ?? context.repo,
    };

    const key = keyOf(target);

    if (seen.has(key)) continue;

    seen.add(key);
    targets.push(target);
  }

  prefetchDeclarations(src, targets);

  for (const target of targets) {
    const row = indexedDeclaration(src, target);

    if (
      !row ||
      sourceCovered({ file: row.file, repo: row.repo, line: row.fact.line })
    )
      continue;

    const graph = graphForRow(index, row);

    const column = identColumn(
      absOf(graph.fileMap, row.file),
      row.fact.span_start,
      row.fact.name,
      row.fact.line,
    );

    const repo = row.repo ?? target.repo;

    const line = `binding ${row.fact.name} ${formatLoc(
      row.file,
      row.fact.line,
      column,
    )}`;

    sections.push({ repo, lines: [line] });
  }

  return sections;
}
