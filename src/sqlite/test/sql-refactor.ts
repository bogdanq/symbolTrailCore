/** Снимок с зафиксированными отпечатками не требует настоящих исходников. */
import path from "node:path";
import type { RepoMaps } from "../store.ts";

export function sqlRefactorMaps(files: readonly string[]): RepoMaps {
  return {
    source: {
      headSha: null,
      files: Object.fromEntries(
        files.map((file) => [
          file,
          {
            contentHash: `hash:${file}`,
            size: 10,
            mtimeNs: "1234567890123456789",
          },
        ]),
      ),
    },
    fileMap: Object.fromEntries(
      files.map((file) => [
        file,
        {
          id: file,
          absPath: path.resolve("/sql-refactor", file),
          out: [],
          in: [],
          exports: {},
        },
      ]),
    ),
    factsMap: {},
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}
