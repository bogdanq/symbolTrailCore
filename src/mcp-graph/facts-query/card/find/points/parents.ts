/** Точные callable-родители точек и резервный индекс объявлений по имени. */
import { asIndex } from "../../../../load";
import type { QuerySource, SearchHit } from "../../../../types";
import { factsOf, graphForRow } from "../../../shared";
import { columnOf, formatLine } from "../../shared";
import { declarationEnd } from "../../shared/source";
import {
  createParentIndex,
  parentDeclaration,
  type ParentIndex,
} from "./parent-index";

export function parentAddressReader(
  src: QuerySource,
): (hit: SearchHit, parentName: string) => string | undefined {
  const index = asIndex(src);
  const files = new Map<string, ParentIndex>();

  function fileParents(hit: SearchHit): ParentIndex {
    const key = JSON.stringify([hit.repo ?? "", hit.file]);
    let parents = files.get(key);

    if (!parents) {
      const graph = graphForRow(index, hit);

      parents = createParentIndex(factsOf(graph, hit.file), {
        file: hit.file,
        repo: hit.repo,
      });

      files.set(key, parents);
    }

    return parents;
  }

  return (hit, parentName) => {
    const parents = fileParents(hit);

    const fact = parentDeclaration(
      parents,
      hit,
      parentName,
    );

    if (!fact) return undefined;

    const column = columnOf(src, {
      file: hit.file,
      line: fact.line,
      name: fact.name,
      repo: hit.repo,
    });

    const end = declarationEnd(src, {
      file: hit.file,
      fact,
      repo: hit.repo,
    });

    return `${fact.name}:${formatLine(
      fact.line,
      column,
      end,
    )}`;
  };
}
