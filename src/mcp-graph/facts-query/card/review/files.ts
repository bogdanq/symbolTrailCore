import * as path from "path";
import * as fs from "fs";
import { asIndex, graphsForRepo } from "../../../load.ts";
import { resolveFileHits, resolveFileId } from "../../../point.ts";
import type { FileHit } from "../../../point.ts";
import type { GraphData, QuerySource } from "../../../types.ts";
import { graphForRow } from "../../shared.ts";
import type { ReviewArgs } from "./args.ts";
import { splitRaw } from "./diff.ts";
import { gitDiff, reviewRoot } from "./git.ts";

type ReviewedFile = {
  file: string;
  graph: GraphData;
  raw?: string;
  error?: "review-error" | "response-too-large";
};

type ReviewFilesResult = { files: ReviewedFile[] } | { error: string };

function ambiguousFile(input: string, hits: FileHit[]): string {
  const candidates = hits
    .map(({ fileId, graph }) => {
      const repo = graph.repo ?? graph.sql?.repo;

      return repo ? `${fileId} repo ${repo}` : graph.fileMap[fileId]!.absPath;
    })
    .sort();

  return [
    `invalid-input: files: ${input}: multiple indexed files; specify repo or an absolute path`,
    ...candidates.map((candidate) => `  ${candidate}`),
  ].join("\n");
}

/** Разрешает алиасы каталогов, сохраняя путь уже удалённого файла. */
function canonicalFile(file: string): string {
  let parent = path.dirname(file);
  const missing: string[] = [path.basename(file)];

  while (!fs.existsSync(parent)) {
    missing.push(path.basename(parent));
    const next = path.dirname(parent);

    if (next === parent) return file;

    parent = next;
  }

  return path.join(fs.realpathSync(parent), ...missing.reverse());
}

/** Сопоставляет входные пути, id снимка и пути сырого Git-диффа. */
export function reviewFiles(
  src: QuerySource,
  args: ReviewArgs,
): ReviewFilesResult {
  const index = asIndex(src);

  if (args.repo && !graphsForRepo(index, args.repo).length) {
    return { error: `invalid-input: repo: unknown repository ${args.repo}` };
  }

  const files: { file: string; graph: GraphData }[] = [];

  for (const input of args.files) {
    const hits = resolveFileHits(
      index,
      input,
      args.repo,
    );

    if (hits.length > 1) return { error: ambiguousFile(input, hits) };

    const graph =
      hits.length === 1
        ? hits[0]!.graph
        : graphForRow(index, { file: input, repo: args.repo });

    const file = resolveFileId(graph.fileMap, input) ?? input;

    files.push({ file, graph });
  }

  const groups = new Map<GraphData, typeof files>();

  for (const entry of files) {
    if (!entry.graph.fileMap[entry.file]) continue;

    const group = groups.get(entry.graph) ?? [];

    group.push(entry);
    groups.set(entry.graph, group);
  }

  const chunks = new Map<GraphData, Map<string, string>>();
  const errors = new Map<GraphData, "review-error" | "response-too-large">();

  for (const [graph, group] of groups) {
    const root = reviewRoot(src, args.repo ?? graph.repo ?? graph.sql?.repo);

    const gitFiles = group.map(({ file }) =>
      path.relative(root, canonicalFile(graph.fileMap[file]!.absPath)),
    );

    const diff = gitDiff(root, gitFiles);

    if (diff.error) {
      errors.set(graph, diff.error);

      continue;
    }

    const raw = splitRaw(diff.raw);

    const mapped = new Map<string, string>();

    for (const [position, { file }] of group.entries()) {
      const chunk = raw.get(gitFiles[position]!);

      if (chunk !== undefined) mapped.set(file, chunk);
    }

    chunks.set(graph, mapped);
  }

  return {
    files: files.map(({ file, graph }) => ({
      file,
      graph,
      raw: chunks.get(graph)?.get(file),
      error: errors.get(graph),
    })),
  };
}
