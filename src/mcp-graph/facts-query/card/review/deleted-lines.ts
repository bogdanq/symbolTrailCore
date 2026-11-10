import type { Fact } from "../../../../code-index/fact-graph";
import type { Hunk } from "./model.ts";

type DeclarationAtLine = (line: number) => Fact | undefined;

/** Координаты удалённых строк на новой стороне без промежуточных массивов. */
function deletionBoundaries(hunks: Hunk[]): Set<number> {
  const boundaries = new Set<number>();

  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      if (line.sign === "-") boundaries.add(line.new);
    }
  }

  return boundaries;
}

/** Удаление внутри decl затрагивает его, удаление целого decl — не его соседа. */
export function* declarationsAcrossDeletions(
  hunks: Hunk[],
  readers: readonly DeclarationAtLine[],
  keyOf: (fact: Fact) => string,
): Generator<Fact> {
  for (const line of deletionBoundaries(hunks)) {
    for (const read of readers) {
      const before = read(line - 1);
      const after = read(line);

      if (before && after && keyOf(before) === keyOf(after)) {
        yield after;
      }
    }
  }
}
