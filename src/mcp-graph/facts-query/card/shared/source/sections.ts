/** Представление готовых диапазонов не читает исходники и не меняет покрытие. */
import { formatLine, formatLoc } from "../column.ts";
import { printFileGroups } from "../grouping.ts";
import { groupsByRepo, type RepoSection } from "../repo.ts";
import type { SourceBlock } from "./coverage.ts";

export function renderSourceSections(
  blocks: readonly SourceBlock[],
): RepoSection[] {
  return groupsByRepo(blocks).map((bucket) => ({
    repo: bucket.repo,
    lines: printFileGroups(bucket.items, {
      fileLine: (file) => `source ${file}`,
      one: (block) => [
        `source ${formatLoc(
          block.file,
          block.range.start,
          undefined,
          block.range.end,
        )}`,
        ...block.lines,
      ],
      lines: (ranges) =>
        [...ranges]
          .sort((left, right) => left.range.start - right.range.start)
          .flatMap((block) => [
            formatLine(
              block.range.start,
              undefined,
              block.range.end,
            ),
            ...block.lines.map((line) => `  ${line}`),
          ]),
    }),
  }));
}
