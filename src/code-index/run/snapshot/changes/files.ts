import * as path from "node:path";
import { getAllFiles } from "../../../file-graph/get-all-files.ts";
import { contentHashOf, fileStampOf } from "../../../../sqlite/store.ts";
import type { GitPaths } from "../../../git/git-changes.ts";
import type { FileProbe } from "./model.ts";

/** Без HEAD пути берём с диска; существующие хеши всё равно допускают инкремент. */
export function listDiskPaths(
  root: string,
  extensions: readonly string[],
): GitPaths {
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

export function fileProbe(root: string): FileProbe {
  return {
    stamp: (id) => fileStampOf(path.resolve(root, id)),
    hash: (id) => contentHashOf(path.resolve(root, id)),
  };
}
