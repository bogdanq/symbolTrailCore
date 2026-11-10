/** Запись Git-истории, blame и связанных задач. */
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";

function writeCommits(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  shas?: Set<string>,
): void {
  for (const [sha, commit] of Object.entries(maps.gitMap.commits)) {
    if (shas && !shas.has(sha)) continue;

    writers.insertCommit.run(
      repoName,
      sha,
      commit.author,
      commit.at,
      commit.message,
    );
  }
}

function writeBlameFiles(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  for (const id of fileIds) {
    const ranges = maps.gitMap.blame[id] ?? [];

    for (const range of ranges) {
      writers.insertBlame.run(
        repoName,
        id,
        range.start,
        range.end,
        range.sha,
      );
    }
  }
}

export function writeDeclLinesForFiles(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  const want = new Set(fileIds);

  for (const row of Object.values(maps.gitMap.decl_lines)) {
    if (!want.has(row.file)) continue;

    writers.insertDeclLine.run(
      repoName,
      row.symbol,
      row.file,
      row.line_start,
      row.line_end,
    );
  }
}

function writeShaPointsForFiles(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  const want = new Set(fileIds);

  for (const [sha, points] of Object.entries(maps.gitMap.sha_points)) {
    if (!maps.gitMap.commits[sha]) continue;

    for (const point of points) {
      if (!want.has(point.file)) continue;

      writers.insertShaPoint.run(
        repoName,
        sha,
        point.file,
        point.symbol,
      );
    }
  }
}

export function writeGit(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
): void {
  writeCommits(
    writers,
    repoName,
    maps,
  );

  writeBlameFiles(
    writers,
    repoName,
    maps,
    Object.keys(maps.gitMap.blame),
  );

  for (const row of Object.values(maps.gitMap.decl_lines)) {
    writers.insertDeclLine.run(
      repoName,
      row.symbol,
      row.file,
      row.line_start,
      row.line_end,
    );
  }

  writeShaPointsForFiles(
    writers,
    repoName,
    maps,
    Object.keys(maps.fileMap),
  );
}

export function writeIssues(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  shas?: Set<string>,
): void {
  for (const issue of Object.values(maps.issueMap.issues)) {
    writers.insertIssue.run(
      repoName,
      issue.id,
      issue.title,
      issue.status,
      issue.url,
    );
  }

  for (const [sha, ids] of Object.entries(maps.issueMap.commit_issue)) {
    if (!maps.gitMap.commits[sha]) continue;

    if (shas && !shas.has(sha)) continue;

    const seen = new Set<string>();

    for (const id of ids) {
      if (seen.has(id)) continue;

      seen.add(id);

      writers.insertCommitIssue.run(
        repoName,
        sha,
        id,
      );
    }
  }
}

function blameShasFor(maps: RepoMaps, fileIds: string[]): Set<string> {
  const shas = new Set<string>();
  const files = new Set(fileIds);

  for (const id of files) {
    for (const range of maps.gitMap.blame[id] ?? []) shas.add(range.sha);
  }

  for (const [sha, points] of Object.entries(maps.gitMap.sha_points)) {
    if (points.some((point) => files.has(point.file))) shas.add(sha);
  }

  return shas;
}

export function rewriteBlameOnly(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  for (const id of fileIds) {
    writers.deleteBlame.run(repoName, id);
    writers.deleteShaPointsFile.run(repoName, id);
  }

  const shas = blameShasFor(maps, fileIds);

  writeCommits(
    writers,
    repoName,
    maps,
    shas,
  );

  writeBlameFiles(
    writers,
    repoName,
    maps,
    fileIds,
  );

  writeShaPointsForFiles(
    writers,
    repoName,
    maps,
    fileIds,
  );

  writeIssues(
    writers,
    repoName,
    maps,
    shas,
  );

  writers.gcCommits.run(
    repoName,
    repoName,
    repoName,
  );

  writers.gcIssues.run(repoName, repoName);
}
