/** Пакетная подготовка имён и разрешение точных объявлений по правилам locate. */
import {
  prefetchDeclarationNames,
  prefetchExportDeclarations,
} from "../../store/index.ts";
import type { DeclRow, QuerySource } from "../../types.ts";
import { locatePoint } from "../locate/index.ts";

type DeclarationTarget = {
  file: string;
  name: string;
  line: number;
  repo?: string;
};

export function locateDeclarations<T extends DeclarationTarget>(
  src: QuerySource,
  targets: readonly T[],
  repo?: string,
): Map<T, DeclRow> {
  prefetchDeclarationNames(
    src,
    targets.map((target) => ({
      file: target.file,
      name: target.name,
      repo: target.repo ?? repo,
    })),
  );

  prefetchExportDeclarations(
    src,
    targets.map((target) => ({ ...target, repo: target.repo ?? repo })),
  );

  const rows = new Map<T, DeclRow>();

  for (const target of targets) {
    const located = locatePoint(src, {
      file: target.file,
      symbol: target.name,
      line: target.line,
      repo: target.repo ?? repo,
    });

    if (!("error" in located) && located.fact) {
      rows.set(target, {
        file: located.fileId,
        fact: located.fact,
        repo: located.repo ?? repo,
      });
    }
  }

  return rows;
}
