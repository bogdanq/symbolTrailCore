/** Адреса новых определений обязательны; строки via относятся к контексту. */
import type { QuerySource } from "../../../types";
import { formatLoc, groupsByRepo, type RepoSection } from "../shared";
import { declarationEnd } from "../shared/source";
import type { resolveDefinitions } from "./definition-targets.ts";

export function printDefinitions(
  src: QuerySource,
  resolved: ReturnType<typeof resolveDefinitions>,
  context = true,
): RepoSection[] {
  return groupsByRepo(resolved).map((bucket) => {
    const lines = ["definitions"];

    for (const target of bucket.items) {
      const { file, fact } = target;

      const location = formatLoc(
        file,
        fact.line,
        undefined,
        declarationEnd(src, target),
      );

      const qualifier =
        !context && target.likely.size
          ? ` likely ${[...target.likely].join(", ")}`
          : "";

      lines.push(
        `  ${fact.name} ${fact.declKind ?? "decl"} ${location}${qualifier}`,
      );

      if (context) {
        lines.push(`    via ${[...target.via].join(", ")}`);
      }
    }

    return { repo: bucket.repo, lines };
  });
}
