/** Куда вести map({ q }): каталог prod-decl, которых фраза нашла больше всего. */
import { asIndex } from "../../../load.ts";
import { graphForRow, isTestFile } from "../../shared.ts";
import type { QuerySource, SearchHit } from "../../../types.ts";
import { parentDir } from "../shared/repo.ts";

/** Файл лежит в корне снимка (`a.js`), каталога нет. Это не модуль — берём сам файл. */
const WIDE_ROOT = "";
/** Победитель — весь `src`, не один модуль. Сужаем до файла, где таких decl больше. */
const WIDE_SRC = "src";

export type AlsoFolder = { folder: string; count: number };

export type PickedArea = {
  area: string;
  also?: AlsoFolder;
};

type FileCount = { count: number; best: number };

type FolderCount = {
  folder: string;
  count: number;
  best: number;
  files: Map<string, FileCount>;
};

function commonDir(a: string, b: string): string {
  if (!a || !b) return WIDE_ROOT;

  const left = a.split("/");
  const right = b.split("/");
  const shared: string[] = [];
  const n = Math.min(left.length, right.length);

  for (let i = 0; i < n; i++) {
    if (left[i] !== right[i]) break;

    shared.push(left[i]!);
  }

  return shared.join("/");
}

function prodDecl(src: QuerySource, hit: SearchHit): boolean {
  if (hit.role !== "decl") return false;

  return !isTestFile(graphForRow(asIndex(src), hit), hit.file);
}

function byCountThenRank(a: FolderCount, b: FolderCount): number {
  return (
    b.count - a.count || a.best - b.best || a.folder.localeCompare(b.folder)
  );
}

function topFile(files: Map<string, FileCount>): string | undefined {
  let best: { file: string; count: number; rank: number } | undefined;

  for (const [file, row] of files) {
    if (
      !best ||
      row.count > best.count ||
      (row.count === best.count &&
        (row.best < best.rank || (row.best === best.rank && file < best.file)))
    ) {
      best = { file, count: row.count, rank: row.best };
    }
  }

  return best?.file;
}

/** Каталог — родитель файла decl. Вторая строка `also` — если с победителем общий только корень или `src`. */
export function pickArea(
  src: QuerySource,
  hits: SearchHit[],
): PickedArea | undefined {
  const folders = new Map<string, FolderCount>();
  let rank = 0;

  for (const hit of hits) {
    const order = rank;
    rank += 1;

    if (!prodDecl(src, hit)) continue;

    const folder = parentDir(hit.file);
    let bucket = folders.get(folder);

    if (!bucket) {
      bucket = { folder, count: 0, best: order, files: new Map() };
      folders.set(folder, bucket);
    }

    bucket.count += 1;

    if (order < bucket.best) bucket.best = order;

    const file = bucket.files.get(hit.file) ?? { count: 0, best: order };
    file.count += 1;

    if (order < file.best) file.best = order;

    bucket.files.set(hit.file, file);
  }

  const ranked = [...folders.values()].sort(byCountThenRank);
  const winner = ranked[0];

  if (!winner) return undefined;

  const area =
    winner.folder === WIDE_ROOT || winner.folder === WIDE_SRC
      ? topFile(winner.files)
      : winner.folder;

  if (!area) return undefined;

  const second = ranked[1];

  if (!second) return { area };

  const shared = commonDir(winner.folder, second.folder);

  if (shared !== WIDE_ROOT && shared !== WIDE_SRC) return { area };

  return { area, also: { folder: second.folder, count: second.count } };
}
