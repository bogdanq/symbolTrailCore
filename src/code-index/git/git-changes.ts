/** git name-status относительно корня индекса. `git ls-files` и `--others` — присутствующие id. Код 0 и пустой stdout diff — этих путей нет. Ненулевой код — старый коммит недоступен. */
import { keepIndexPath } from "../file-graph/index-path.ts";
import { runGit as gitRun } from "./git-run.ts";
import { sharedGitFiles, sharedGitPaths } from "./read-session.ts";
import { consume, keptIds, type GitPathBucket } from "./git-path-status.ts";

export type GitPathList = {
  head: string;
  touch: string[];
  gone: string[];
  /** Пути, которые живы и попали в diff коммитов (`head_sha` → `HEAD`), не в рабочее дерево. */
  commitDiff: string[];
  /** Отслеживаемые и неотслеживаемые id после `keepIndexPath`. Файл в индексе, стёртый с диска, здесь остаётся. */
  present: Set<string>;
};

export type GitPaths =
  { ok: true; list: GitPathList } | { ok: false; reason: string };

/** Полный список Git: отслеживаемые и новые файлы с теми же правилами ignore. */
export function listGitFiles(
  cwd: string,
  extensions: readonly string[],
  environment?: NodeJS.ProcessEnv,
): string[] | null {
  const shared =
    environment === undefined ? sharedGitFiles(cwd, extensions) : undefined;

  if (shared !== undefined) return shared;

  const listed = gitRun(
    cwd,
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "."],
    undefined,
    environment,
  );

  if (!listed || listed.code !== 0) return null;

  return [...new Set(listed.stdout.split("\0"))]
    .filter((id) => id !== "" && keepIndexPath(id, extensions))
    .sort();
}

/** cwd — корень индекса. `--relative`: id в базе совпадает с напечатанным путём. */
export function listGitPaths(
  cwd: string,
  headSha: string,
  extensions: readonly string[],
): GitPaths {
  const shared = sharedGitPaths(
    cwd,
    headSha,
    extensions,
  );

  if (shared !== undefined) return shared;

  const head = gitRun(cwd, ["-c", "core.quotepath=false", "rev-parse", "HEAD"]);

  if (!head || head.code !== 0)
    return { ok: false, reason: "git rev-parse failed" };

  const headNow = head.stdout.trim();

  if (!headNow) return { ok: false, reason: "git rev-parse failed" };

  const bucket: GitPathBucket = {
    touch: new Set(),
    gone: new Set(),
    commitDiff: new Set(),
  };

  if (
    headNow !== headSha &&
    !consume(
      bucket,
      gitRun(cwd, [
        ...GIT_PATH_ARGS,
        "diff",
        "--name-status",
        "--relative",
        headSha,
        "HEAD",
      ]),
      extensions,
      true,
    )
  )
    return { ok: false, reason: "git diff failed" };

  const runs = readWorkingPaths(cwd);

  for (const run of [runs.work, runs.cached, runs.others]) {
    if (
      !consume(
        bucket,
        run,
        extensions,
        false,
      )
    )
      return { ok: false, reason: "git diff failed" };
  }

  return finishPaths(
    headNow,
    bucket,
    runs,
    extensions,
  );
}

const GIT_PATH_ARGS = ["-c", "core.quotepath=false"];

function readWorkingPaths(cwd: string) {
  return {
    work: gitRun(cwd, [
      ...GIT_PATH_ARGS,
      "diff",
      "--name-status",
      "--relative",
      "HEAD",
    ]),
    cached: gitRun(cwd, [
      ...GIT_PATH_ARGS,
      "diff",
      "--name-status",
      "--relative",
      "--cached",
    ]),
    tracked: gitRun(cwd, [...GIT_PATH_ARGS, "ls-files"]),
    others: gitRun(cwd, [
      ...GIT_PATH_ARGS,
      "ls-files",
      "--others",
      "--exclude-standard",
    ]),
  };
}

function finishPaths(
  headNow: string,
  bucket: GitPathBucket,
  runs: ReturnType<typeof readWorkingPaths>,
  extensions: readonly string[],
): GitPaths {
  const present = keptIds(runs.tracked, extensions);
  const untracked = keptIds(runs.others, extensions);

  if (!present || !untracked) return { ok: false, reason: "git diff failed" };

  for (const id of untracked) {
    present.add(id);
  }

  return {
    ok: true,
    list: {
      head: headNow,
      touch: [...bucket.touch],
      gone: [...bucket.gone],
      commitDiff: [...bucket.commitDiff],
      present,
    },
  };
}
