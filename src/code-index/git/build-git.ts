/** file-map + facts → git-map (blame, sha_points) + issue-map из message. */
import * as fs from "fs";
import type { FactsMap } from "../fact-graph/model/types.ts";
import { runGitAsync } from "./git-run.ts";
import { collectBlame, type BlameCollect } from "./collect-blame.ts";
import { buildIssueMap } from "./build-issues.ts";
import type { GitMap, IssueMap, IssueTemplate, ShaPoint } from "./git-types.ts";
import { SourceLines } from "../source-lines.ts";
import { declSegments, firstSegmentAt, type DeclRange } from "./decl-ranges.ts";
import type { Node } from "../file-graph/types.ts";
import { capturedSource } from "../run/input/captured-sources.ts";

export { collectBlame, type BlameCollect } from "./collect-blame.ts";

type BuildGitMapArgs = {
  fileMap: Record<string, Node>;
  factsMap: FactsMap;
  gitCwd: string;
  /** Нет шаблона — ключи задач не ищем. */
  issue?: IssueTemplate;
  /** Только эти id — blame / sha_points. Нет списка — все файлы. */
  blameFiles?: readonly string[];
};

export type GitIssueMaps = {
  gitMap: GitMap;
  issueMap: IssueMap;
};

export async function repoIsGit(cwd: string): Promise<boolean> {
  return (
    (await runGitAsync(cwd, ["rev-parse", "--is-inside-work-tree"]))?.trim() ===
    "true"
  );
}

export function emptyGitIssueMaps(issue?: IssueTemplate): GitIssueMaps {
  return {
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: buildIssueMap({}, issue),
  };
}

function collectDeclarationLines(
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
) {
  const decl_lines: GitMap["decl_lines"] = {};
  const declsByFile = new Map<string, DeclRange[]>();

  for (const file of Object.values(fileMap)) {
    let source: string;

    try {
      const bytes = capturedSource(file.absPath)?.bytes;

      source = bytes
        ? Buffer.from(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength,
          ).toString("utf8")
        : fs.readFileSync(file.absPath, "utf-8");
    }

    catch {
      continue;
    }

    const facts = factsMap[file.id]?.facts ?? [];
    const fileDecls: DeclRange[] = [];
    const lines = new SourceLines(source);

    for (const fact of facts) {
      if (
        fact.role !== "decl" ||
        fact.span_start == null ||
        fact.span_end == null
      ) {
        continue;
      }

      const lineStart = lines.lineAt(fact.span_start);

      const last =
        fact.span_end > fact.span_start ? fact.span_end - 1 : fact.span_start;

      const lineEnd = lines.lineAt(last);

      const row: DeclRange = {
        file: file.id,
        symbol: fact.symbol,
        line_start: lineStart,
        line_end: lineEnd,
        span_start: fact.span_start,
        span_end: fact.span_end,
      };

      decl_lines[fact.symbol] = {
        file: row.file,
        symbol: row.symbol,
        line_start: row.line_start,
        line_end: row.line_end,
      };

      fileDecls.push(row);
    }

    declsByFile.set(file.id, fileDecls);
  }

  return { decl_lines, declsByFile };
}

function collectShaPoints(
  { blame, commits, blameIds }: BlameCollect,
  declsByFile: ReadonlyMap<string, DeclRange[]>,
): GitMap["sha_points"] {
  const sha_points: GitMap["sha_points"] = {};
  const seen = new Set<string>();

  for (const id of blameIds) {
    const ranges = blame[id];

    if (!ranges) continue;

    const decls = declsByFile.get(id) ?? [];

    if (decls.length === 0) continue;

    const segments = declSegments(decls);

    for (const range of ranges) {
      if (!commits[range.sha]) continue;

      for (let index = firstSegmentAt(segments, range.start); ; index += 1) {
        const segment = segments[index];

        if (!segment || segment.start > range.end) break;

        const sha = range.sha;
        const pick = segment.declaration;
        const key = `${sha}\0${pick.file}\0${pick.symbol}`;

        if (seen.has(key)) continue;

        seen.add(key);
        const point: ShaPoint = { file: pick.file, symbol: pick.symbol };
        const list = sha_points[sha];

        if (list) list.push(point);

        else sha_points[sha] = [point];
      }
    }
  }

  return sha_points;
}

export function finishGitMap(
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  collected: BlameCollect,
  issue?: IssueTemplate,
): GitIssueMaps {
  const { blame, commits } = collected;

  const { decl_lines, declsByFile } = collectDeclarationLines(
    fileMap,
    factsMap,
  );

  const sha_points = collectShaPoints(collected, declsByFile);
  const gitMap: GitMap = { commits, blame, decl_lines, sha_points };

  return { gitMap, issueMap: buildIssueMap(commits, issue) };
}

export async function buildGitMap({
  fileMap,
  factsMap,
  gitCwd,
  issue,
  blameFiles,
  onBlame,
}: BuildGitMapArgs & {
  onBlame?: (done: number, total: number) => void;
}): Promise<GitIssueMaps> {
  if (!(await repoIsGit(gitCwd))) return emptyGitIssueMaps(issue);

  const blameIds =
    blameFiles != null
      ? blameFiles.filter((id) => fileMap[id])
      : Object.keys(fileMap);

  const files = blameIds.flatMap((id) => {
    const file = fileMap[id];

    return file ? [{ id, absPath: file.absPath }] : [];
  });

  let done = 0;

  const collected = await collectBlame(
    gitCwd,
    files,
    () => {
      done += 1;
      onBlame?.(done, files.length);
    },
  );

  return finishGitMap(
    fileMap,
    factsMap,
    collected,
    issue,
  );
}
