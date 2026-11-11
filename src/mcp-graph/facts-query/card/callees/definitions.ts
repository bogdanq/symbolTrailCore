/** Адреса новых определений обязательны; строки via относятся к контексту. */
import type { QuerySource } from "../../../types";
import {
  formatLine,
  formatLoc,
  groupsByRepo,
  type RepoSection,
} from "../shared";
import { printFileGroups } from "../shared/grouping.ts";
import { declarationEnd } from "../shared/source";
import type { resolveDefinitions } from "./definition-targets.ts";

type Definition = ReturnType<typeof resolveDefinitions>[number];

function definitionLines(
  src: QuerySource,
  target: Definition,
  context: boolean,
  fullAddress: boolean,
): string[] {
  const { file, fact } = target;
  const end = declarationEnd(src, target);

  const location = fullAddress
    ? formatLoc(
        file,
        fact.line,
        undefined,
        end,
      )
    : formatLine(
        fact.line,
        undefined,
        end,
      );

  const qualifier =
    !context && target.likely.size
      ? ` likely ${[...target.likely].join(", ")}`
      : "";

  const kind = fact.declKind ?? "decl";

  const heading = fullAddress
    ? `${fact.name} ${kind} ${location}`
    : `${location} ${kind} ${fact.name}`;

  return [
    `${heading}${qualifier}`,
    ...(context ? [`  via ${[...target.via].join(", ")}`] : []),
  ];
}

export function printDefinitions(
  src: QuerySource,
  resolved: ReturnType<typeof resolveDefinitions>,
  context = true,
): RepoSection[] {
  return groupsByRepo(resolved).map((bucket) => ({
    repo: bucket.repo,
    lines: [
      "definitions",
      ...printFileGroups(bucket.items, {
        pad: 2,
        one: (target) =>
          definitionLines(
            src,
            target,
            context,
            true,
          ),
        lines: (targets) =>
          targets.flatMap((target) =>
            definitionLines(
              src,
              target,
              context,
              false,
            ),
          ),
      }),
    ],
  }));
}
