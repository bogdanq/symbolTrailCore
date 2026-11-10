/** Сбор диапазонов blame и пакетная загрузка метаданных уникальных коммитов. */
import { mapPool } from "../run/jobs/pool.ts";
import { gitJobCap } from "./job-pool.ts";
import { runGitAsync } from "./git-run.ts";
import type { BlameRange, GitCommit } from "./git-types.ts";
import {
  addBlameRanges,
  commitBatches,
  createBlameCollection,
  type BlameCollect,
} from "./blame-collection.ts";

export { COMMIT_BATCH_SIZE, type BlameCollect } from "./blame-collection.ts";

const BLAME_HEAD = /^([0-9a-f]{40,64}) (\d+) (\d+) (\d+)$/;

function parseBlameRanges(text: string): BlameRange[] {
  const ranges: BlameRange[] = [];

  for (const line of text.split("\n")) {
    const m = BLAME_HEAD.exec(line);

    if (!m) continue;

    const start = Number(m[3]);

    ranges.push({ start, end: start + Number(m[4]) - 1, sha: m[1] });
  }

  return ranges;
}

function mergeBlame(groups: BlameRange[]): BlameRange[] {
  // Incremental выдаёт группы по мере обхода истории, а не по порядку строк.
  groups.sort((a, b) => a.start - b.start);

  const ranges: BlameRange[] = [];

  for (const row of groups) {
    const last = ranges[ranges.length - 1];

    if (last && last.sha === row.sha && last.end + 1 === row.start) {
      last.end = row.end;
    }

    else {
      ranges.push(row);
    }
  }

  return ranges;
}

export async function blameFile(
  gitCwd: string,
  absPath: string,
): Promise<BlameRange[]> {
  const text = await runGitAsync(gitCwd, [
    "blame",
    "--incremental",
    "--",
    absPath,
  ]);

  if (text == null) return [];

  return mergeBlame(parseBlameRanges(text));
}

export async function loadCommitBatch(
  gitCwd: string,
  shas: readonly string[],
): Promise<Record<string, GitCommit>> {
  const raw = await runGitAsync(gitCwd, [
    "log",
    "--no-walk=unsorted",
    "-z",
    "--format=%H%x00%an%x00%aI%x00%B",
    ...shas,
    "--",
  ]);

  if (raw == null) {
    if (shas.length <= 1) return {};

    // Ошибка одного объекта или лимит вывода не должны скрывать соседние коммиты.
    const middle = Math.floor(shas.length / 2);
    const first = await loadCommitBatch(gitCwd, shas.slice(0, middle));
    const second = await loadCommitBatch(gitCwd, shas.slice(middle));

    return { ...first, ...second };
  }

  const fields = raw.split("\0");
  const commits: Record<string, GitCommit> = {};

  for (let index = 0; index + 3 < fields.length; index += 4) {
    commits[fields[index]!] = {
      author: fields[index + 1]!,
      at: fields[index + 2]!,
      message: fields[index + 3]!.trimEnd(),
    };
  }

  return commits;
}

/** Пул `git blame` / `git log`. Порядок id в карте — порядок `blameIds`. */
export async function collectBlame(
  gitCwd: string,
  files: readonly { id: string; absPath: string }[],
  onTick?: () => void,
): Promise<BlameCollect> {
  const cap = Math.min(gitJobCap(), Math.max(1, files.length));

  const ranges = await mapPool(
    files,
    cap,
    async (file) => {
      const row = await blameFile(gitCwd, file.absPath);
      onTick?.();

      return row;
    },
  );

  const collection = createBlameCollection(files);

  files.forEach((file, index) => {
    addBlameRanges(
      collection,
      file.id,
      ranges[index] ?? [],
    );
  });

  const loaded = await mapPool(
    commitBatches(collection.shas),
    cap,
    (batch) => loadCommitBatch(gitCwd, batch),
  );

  for (const batch of loaded) {
    Object.assign(collection.collected.commits, batch);
  }

  return collection.collected;
}
