/** Использования полей типа и функций, принимающих или возвращающих тип. */
import {
  typeMemberDecls,
  typePassThroughDecls,
  prefetchRelations,
  prefetchExportDeclarations,
} from "../../store";
import type { DeclRow, FactSite, QuerySource } from "../../types";
import { usedBySites } from "./direct-usage";

function declarationUses(
  src: QuerySource,
  declarations: readonly DeclRow[],
  ofRepo?: string,
): FactSite[] {
  const sites: FactSite[] = [];

  const targets = declarations.map((row) => ({
    file: row.file,
    name: row.fact.name,
    symbol: row.fact.symbol,
    repo: row.repo ?? ofRepo,
  }));

  prefetchExportDeclarations(src, targets);
  prefetchRelations(src, targets);

  for (const target of targets) {
    sites.push(...usedBySites(src, target));
  }

  return sites;
}

export function typeMemberUsedBy(
  src: QuerySource,
  ofSymbol: string,
  ofRepo?: string,
): FactSite[] {
  return declarationUses(
    src,
    typeMemberDecls(
      src,
      ofSymbol,
      ofRepo,
    ),
    ofRepo,
  );
}

export function typePassThroughUsedBy(
  src: QuerySource,
  ofSymbol: string,
  ofName: string,
  ofRepo?: string,
): FactSite[] {
  const declarations = typePassThroughDecls(
    src,
    ofSymbol,
    ofName,
    ofRepo,
  );

  return declarationUses(
    src,
    declarations,
    ofRepo,
  );
}
