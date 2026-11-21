/** Плоские исходники сохраняют файлы, физические строки и границы покрытия. */
import { groupByKey } from "../grouping.ts";
import { groupsByRepo, type RepoSection } from "../repo.ts";
import type { SourceBlock } from "./coverage.ts";
import {
  markFileSection,
  markSourceSection,
} from "../../../../source-delivery/output.ts";

export function renderSourceSections(
  blocks: readonly SourceBlock[],
): RepoSection[] {
  return groupsByRepo(blocks).map((bucket) => ({
    repo: bucket.repo,
    flat: true,
    lines: groupByKey(bucket.items, (block) => block.file).flatMap(
      (group, index) => [
        ...(index ? [""] : []),
        ...markFileSection([
          `[SOURCE] ${group.key}`,
          ...[...group.items]
            .sort((left, right) => left.range.start - right.range.start)
            .flatMap((block) => markSourceSection(block.lines)),
        ]),
      ],
    ),
  }));
}
