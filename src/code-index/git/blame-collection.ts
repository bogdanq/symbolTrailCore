/** Агрегация диапазонов и уникальных коммитов без запуска Git-команд. */
import type { BlameRange, GitMap } from "./git-types.ts";

export const COMMIT_BATCH_SIZE = 128;

export type BlameCollect = {
  blame: GitMap["blame"];
  commits: GitMap["commits"];
  blameIds: string[];
};

export type BlameCollection = {
  collected: BlameCollect;
  shas: Set<string>;
};

export function createBlameCollection(
  files: readonly { id: string }[],
): BlameCollection {
  return {
    collected: {
      blame: {},
      commits: {},
      blameIds: files.map((file) => file.id),
    },
    shas: new Set(),
  };
}

export function addBlameRanges(
  collection: BlameCollection,
  fileId: string,
  ranges: BlameRange[],
): void {
  if (ranges.length > 0) collection.collected.blame[fileId] = ranges;

  for (const range of ranges) {
    if (!/^0+$/.test(range.sha)) collection.shas.add(range.sha);
  }
}

export function commitBatches(shas: ReadonlySet<string>): string[][] {
  const batches: string[][] = [];
  let batch: string[] = [];

  for (const sha of shas) {
    if (batch.length === COMMIT_BATCH_SIZE) batch = [];

    if (batch.length === 0) batches.push(batch);

    batch.push(sha);
  }

  return batches;
}
