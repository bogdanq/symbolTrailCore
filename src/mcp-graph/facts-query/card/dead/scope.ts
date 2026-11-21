/** Обязательный путь ограничивает объявления файлом или деревом каталога. */
import * as path from "node:path";
import { asIndex, graphsForRepo } from "../../../load.ts";
import type { QuerySource } from "../../../types.ts";
import type { ResolvedFile } from "../../shared.ts";
import type { DeadArgs } from "./model.ts";

export function deadFiles(
  src: QuerySource,
  args: DeadArgs,
): { files: ResolvedFile[] } | { error: string } {
  const input = args.src?.trim();

  if (!input) return { error: "Укажи src: путь к файлу или папке" };

  const index = asIndex(src);
  const graphs = graphsForRepo(index, args.repo);

  if (args.repo && graphs.length === 0)
    return { error: `Репо не найден: ${args.repo}` };

  const normalized = path.normalize(input);
  const root = path.parse(normalized).root;

  const scope =
    normalized.length > root.length
      ? normalized.replace(/[/\\]+$/, "")
      : normalized;

  const absolute = path.isAbsolute(scope);
  const prefix = scope.endsWith(path.sep) ? scope : `${scope}${path.sep}`;
  const files: ResolvedFile[] = [];

  for (const graph of graphs) {
    const exact = !absolute && graph.fileMap[scope];

    if (exact) {
      files.push({ id: exact.id, graph });

      continue;
    }

    for (const node of Object.values(graph.fileMap)) {
      const file = path.normalize(absolute ? node.absPath : node.id);

      if (
        (!absolute && scope === ".") ||
        file === scope ||
        file.startsWith(prefix)
      )
        files.push({ id: node.id, graph });
    }
  }

  if (files.length === 0) return { error: `Путь не найден: ${input}` };

  return { files };
}
