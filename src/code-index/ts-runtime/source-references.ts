/** Метаданные TS снимаются с тех же байтов, что синтаксис и content_hash. */
import path from "node:path";
import ts from "typescript";

export type SourceReferences = {
  paths: string[];
  types: string[];
  imports: string[];
  relativeImports: string[];
};

export function sourceReferences(
  file: string,
  source: string,
): SourceReferences {
  const metadata = ts.preProcessFile(
    source,
    true,
    true,
  );

  const directory = path.dirname(file);

  const imports = metadata.importedFiles.map((reference) => reference.fileName);

  return {
    paths: metadata.referencedFiles.map((reference) =>
      path.resolve(directory, reference.fileName),
    ),
    types: metadata.typeReferenceDirectives.map(
      (reference) => reference.fileName,
    ),
    imports,
    relativeImports: imports
      .filter((name) => name.startsWith(".") || path.isAbsolute(name))
      .map((name) => path.resolve(directory, name)),
  };
}
