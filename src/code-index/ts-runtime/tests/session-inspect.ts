import type { Snapshot } from "../sync.ts";

export function importedDeclaration(
  snapshot: Snapshot,
  entry: string,
): string | undefined {
  const project = snapshot.getDefaultProjectForFile(entry)!;
  const source = project.program.getSourceFile(entry)!;

  const symbol = project.checker.getSymbolAtPosition(
    entry,
    source.text.lastIndexOf("pick()"),
  );

  return symbol
    ? project.checker.getAliasedSymbol(symbol).declarations[0]?.path
    : undefined;
}

export function inspect(snapshot: Snapshot, entry: string) {
  const project = snapshot.getDefaultProjectForFile(entry)!;
  const source = project.program.getSourceFile(entry)!;

  const symbol = project.checker.getSymbolAtPosition(
    entry,
    source.text.lastIndexOf("pick()"),
  )!;

  const target = project.checker.getAliasedSymbol(symbol);

  const signature = project.rawChecker
    .getTypeOfSymbolAtLocation(target.raw, source)
    .getCallSignatures()[0]!;

  return {
    project,
    source,
    target: target.declarations[0]?.path,
    properties: project.rawChecker
      .getReturnTypeOfSignature(signature)
      .getProperties()
      .map((property) => property.name),
  };
}
