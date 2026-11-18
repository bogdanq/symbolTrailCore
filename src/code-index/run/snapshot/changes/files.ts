import * as path from "node:path";
import { getAllFiles } from "../../../file-graph/get-all-files.ts";
import { contentHashOf, fileStampOf } from "../../../../sqlite/store.ts";
import type { GitPaths } from "../../../git/git-changes.ts";
import type { FileProbe } from "./model.ts";
import { capturedSource } from "../../input/captured-sources.ts";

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
    stamp: (id) => {
      const file = path.resolve(root, id);
      const source = capturedSource(file);

      return source
        ? {
            size: source.bytes.length,
            mtimeNs: source.mtimeNs,
            contentHash: source.hash,
          }
        : fileStampOf(file);
    },
    hash: (id) => {
      const file = path.resolve(root, id);

      return capturedSource(file)?.hash ?? contentHashOf(file);
    },
  };
}
