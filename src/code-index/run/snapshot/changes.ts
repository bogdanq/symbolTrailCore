/** Список путей снимка: git, иначе обход. Хеш у названных путей и у того же id с другой парой size/mtime. */
import * as path from "path";
import { logEvent } from "../../../cli/log.ts";
import { fileTag } from "../../file-graph/nodes.ts";
import type { Node } from "../../file-graph/types.ts";
import { listGitPaths, type GitPaths } from "../../git/git-changes.ts";
import { readGitAncestors, readGitHead } from "../../git/read-session.ts";
import { getAllFiles } from "../../file-graph/get-all-files.ts";
import { contentHashOf, fileStampOf } from "../../../sqlite/store.ts";
import type { RepoWritePlan, StoredRepoState } from "../../../sqlite/store.ts";
import { resolutionChanged } from "../../file-graph/watch";

export type IndexWalk = {
  kind: "walk";
  /** Старый коммит недоступен: разобрать каждый файл обхода, хеш не решает. */
  parseAll?: boolean;
};

export type IndexDelta = {
  kind: "delta";
  plan: RepoWritePlan;
  /** tree-sitter этих id. Остальные не читать. */
  parse: string[];
  fileIds: string[];
};

/** Список путей пуст и blame живой. Факты не читать. `fileIds` — id для resolve, без слоёв. */
export type IndexQuiet = {
  kind: "quiet";
  fileIds: string[];
};

export type IndexChange = IndexWalk | IndexDelta | IndexQuiet;

function unique(ids: Iterable<string>): string[] {
  return [...new Set(ids)].sort();
}

function isZeroSha(sha: string): boolean {
  return /^0+$/.test(sha);
}

/** Один `rev-list`: sha нет в предках HEAD — id устарел. Команда не вышла — все такие id устарели. */
function staleBlame(
  cwd: string,
  alive: ReadonlySet<string>,
  storedBlame: readonly { file: string; sha: string }[] | undefined,
): string[] {
  if (!storedBlame?.length) return [];

  const filesBySha = new Map<string, Set<string>>();

  for (const row of storedBlame) {
    if (!alive.has(row.file) || !row.sha || isZeroSha(row.sha)) continue;

    const files = filesBySha.get(row.sha) ?? new Set<string>();

    files.add(row.file);
    filesBySha.set(row.sha, files);
  }

  if (filesBySha.size === 0) return [];

  const ancestors = readGitAncestors(cwd);
  const ids = new Set<string>();

  for (const [sha, files] of filesBySha) {
    if (ancestors?.has(sha)) continue;

    for (const id of files) ids.add(id);
  }

  return [...ids];
}

function nodeOf(root: string, id: string): Node {
  const tag = fileTag(id);

  return {
    id,
    absPath: path.resolve(root, id),
    ...(tag ? { tag } : {}),
    in: [],
    out: [],
    exports: {},
  };
}

export function skeletonMap(
  root: string,
  ids: readonly string[],
): Record<string, Node> {
  const fileMap: Record<string, Node> = {};

  for (const id of ids) fileMap[id] = nodeOf(root, id);

  return fileMap;
}

function logWalk(reason: string): void {
  logEvent("full walk", { reason });
}

/** Без HEAD пути берём с диска; существующие хеши всё равно допускают инкремент. */
function listDiskPaths(root: string, extensions: readonly string[]): GitPaths {
  const present = new Set(
    getAllFiles(root, [...extensions]).map((file) =>
      path.relative(root, file).split(path.sep).join("/"),
    ),
  );

  return {
    ok: true,
    list: {
      head: "",
      touch: [],
      gone: [],
      commitDiff: [],
      present,
    },
  };
}

/**
 * Нет сохранённого `head_sha` — список с диска, хеши дают quiet/delta.
 * Первый снимок или ошибка git — резервный обход.
 * `git diff` старого sha упал — обход и разбор каждого файла.
 * Id базы нет среди присутствующих — gone. Id git нет в базе — touch, даже если diff пуст.
 * Тот же id с другой парой size/mtime — touch. Совпавшая пара не хешируется.
 */
export function selectIndexChange(
  root: string,
  extensions: readonly string[],
  prev: StoredRepoState | undefined,
  storedBlame: readonly { file: string; sha: string }[] | undefined,
  alias?: string,
  sourceRoot?: string,
  exposes?: Record<string, string>,
  federationName?: string,
  collectBlame = true,
): IndexChange {
  const resolveAll =
    prev != null &&
    resolutionChanged(
      root,
      prev.configuration,
      alias,
      sourceRoot,
      exposes,
      federationName,
    );

  const headSha = prev?.headSha;

  if (!prev) return { kind: "walk" };

  const listed = headSha
    ? listGitPaths(
        root,
        headSha,
        extensions,
      )
    : listDiskPaths(root, extensions);

  if (!listed.ok) {
    logWalk(listed.reason);

    return resolveAll || listed.reason === "git diff failed"
      ? { kind: "walk", parseAll: true }
      : { kind: "walk" };
  }

  const { list } = listed;
  const gone = new Set(list.gone);
  const touch = new Set(list.touch);
  const parseMissing = new Set(prev.parseMissing ?? []);

  for (const id of parseMissing) {
    touch.add(id);
  }

  for (const id of Object.keys(prev.files)) {
    if (list.present.has(id)) continue;

    gone.add(id);
    touch.delete(id);
  }

  for (const id of list.present) {
    if (prev.files[id] || gone.has(id)) continue;

    touch.add(id);
  }

  const alive = new Set<string>();

  for (const id of Object.keys(prev.files)) {
    if (!gone.has(id)) alive.add(id);
  }

  const commitDiff = new Set(list.commitDiff);

  const blame = new Set(
    collectBlame
      ? staleBlame(
          root,
          alive,
          storedBlame,
        )
      : [],
  );

  if (collectBlame && (list.head || readGitHead(root))) {
    const covered = new Set(storedBlame?.map((row) => row.file) ?? []);

    for (const id of list.present) {
      if (!gone.has(id) && !covered.has(id)) blame.add(id);
    }
  }

  for (const id of alive) {
    if (touch.has(id)) continue;

    const stored = prev.files[id];
    const stamp = fileStampOf(path.resolve(root, id));

    if (
      stored?.size != null &&
      stored.mtimeNs != null &&
      stamp &&
      stored.size === stamp.size &&
      stored.mtimeNs === stamp.mtimeNs
    ) {
      continue;
    }

    touch.add(id);
  }

  if (touch.size === 0 && gone.size === 0 && blame.size === 0 && !resolveAll) {
    return { kind: "quiet", fileIds: Object.keys(prev.files) };
  }

  const parse: string[] = [];
  const files: string[] = [];
  const stamps: string[] = [];

  for (const id of touch) {
    if (gone.has(id)) continue;

    const abs = path.resolve(root, id);
    const hash = contentHashOf(abs);

    if (!hash) {
      gone.add(id);
      alive.delete(id);
      continue;
    }

    alive.add(id);
    const stored = prev.files[id];

    if (
      stored?.contentHash &&
      stored.contentHash === hash &&
      !parseMissing.has(id)
    ) {
      const stamp = fileStampOf(abs);

      if (
        stamp &&
        (stored.size !== stamp.size || stored.mtimeNs !== stamp.mtimeNs)
      ) {
        stamps.push(id);
      }

      if (commitDiff.has(id)) blame.add(id);

      continue;
    }

    parse.push(id);
    files.push(id);
    blame.add(id);
  }

  for (const id of gone) blame.delete(id);

  // Git продолжает называть неизменённые dirty/untracked пути: одинаковый хеш не требует дельты.
  if (
    files.length === 0 &&
    stamps.length === 0 &&
    gone.size === 0 &&
    blame.size === 0 &&
    !resolveAll
  ) {
    return { kind: "quiet", fileIds: [...alive] };
  }

  const fileSet = new Set(files);

  return {
    kind: "delta",
    parse,
    fileIds: [...alive],
    plan: {
      files: unique(files),
      ...(resolveAll
        ? { resolve: [...alive].filter((id) => !fileSet.has(id)).sort() }
        : {}),
      edges: resolveAll ? [...alive].sort() : [],
      exports: resolveAll ? [...alive].sort() : [],
      blame: unique(blame),
      stamps: unique(stamps.filter((id) => !fileSet.has(id))),
    },
  };
}
