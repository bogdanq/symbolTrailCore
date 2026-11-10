/** Полная область review не зависит от доставки дополнительного контекста. */
import { asIndex } from "../../../load.ts";
import { graphForRow } from "../../shared.ts";
import type { GraphData, QuerySource } from "../../../types.ts";
import type { ReviewArgs } from "./args.ts";
import { parseHunks } from "./diff.ts";
import { reviewFiles } from "./files.ts";
import { reviewImpact } from "./impact.ts";

type FileRef = { file: string; repo?: string };

export function reviewSelection(src: QuerySource, args: ReviewArgs) {
  const index = asIndex(src);
  const selected = reviewFiles(src, args);
  const groups: ReturnType<typeof reviewImpact> = [];

  if ("error" in selected) {
    return {
      raw: [selected.error],
      groups,
      contains: (_target: FileRef) => false,
    };
  }

  const files = selected.files;
  const scope = new Map<GraphData, Set<string>>();

  for (const { file, graph } of files) {
    const paths = scope.get(graph) ?? new Set<string>();
    paths.add(file);
    scope.set(graph, paths);
  }

  const contains = (target: FileRef) =>
    scope.get(graphForRow(index, target))?.has(target.file) ?? false;

  const raw: string[] = [];

  for (const { file, graph, raw: diff, error } of files) {
    if (!graph.fileMap[file]) {
      raw.push(`${file} not-indexed`);

      continue;
    }

    if (error) {
      raw.push(
        `${error}: ${file}: git diff unavailable; review delivery is not complete`,
      );

      continue;
    }

    if (!diff) {
      raw.push(`${file} no-diff`);

      continue;
    }

    raw.push(diff);
    const hunks = parseHunks(diff);

    if (!hunks.length) continue;

    groups.push(
      ...reviewImpact(src, {
        file,
        graph,
        hunks,
        repo: args.repo ?? graph.repo ?? graph.sql?.repo,
        contains,
      }),
    );
  }

  return { raw, groups, contains };
}

export type ReviewSelection = ReturnType<typeof reviewSelection>;
