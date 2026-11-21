/** Адреса деклараций и однозначный выбор снимка в пределах одного чтения. */
import { asIndex, graphsForRepo } from "../load";
import type { GraphData, QuerySource } from "../types";

export type FileAddress = { file: string; repo?: string };

export type DeclarationAddress = FileAddress & { symbol: string };

export function addressGraphReader(
  src: QuerySource,
): (target: FileAddress) => GraphData | undefined {
  const index = asIndex(src);
  const cache = new Map<string, GraphData | undefined>();

  return (target) => {
    const key = JSON.stringify([target.repo ?? "", target.file]);

    if (cache.has(key)) return cache.get(key);

    let found: GraphData | undefined;

    for (const graph of graphsForRepo(index, target.repo)) {
      if (!graph.fileMap[target.file]) continue;

      if (found) {
        cache.set(key, undefined);

        return undefined;
      }

      found = graph;
    }

    cache.set(key, found);

    return found;
  };
}
