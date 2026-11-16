/** Экспортные позиции определяют файлы для пакетного чтения объявлений. */
import type { QuerySource } from "../types";
import { addressGraphReader, type FileAddress } from "./addresses";
import { prefetchFileDeclarations } from "./file-declarations-prefetch";

export { prefetchFileDeclarations } from "./file-declarations-prefetch";

/** Пакет учитывает только файлы с точными экспортными позициями. */
export function prefetchExportDeclarations(
  src: QuerySource,
  targets: readonly FileAddress[],
): void {
  const graphOf = addressGraphReader(src);

  prefetchFileDeclarations(
    src,
    targets.filter((target) => {
      const graph = graphOf(target);

      return Object.values(graph?.fileMap[target.file]?.exports ?? {}).some(
        (site) => site.offset != null,
      );
    }),
  );
}
