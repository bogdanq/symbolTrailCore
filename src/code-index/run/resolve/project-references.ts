/** Директивы TS дополняют import-граф, не исключая ambient и global зависимости. */
import path from "node:path";
import ts from "typescript";
import type { Node } from "../../file-graph/types.ts";
import { parsedFilesOf } from "../parse/cache.ts";

export type References = {
  paths: string[];
  types: string[];
  imports: string[];
  relativeImports: string[];
};

const MAX_REFERENCE_ENTRIES = 10_000;
const references = new Map<string, References>();

export function projectReferences(
  fileMap: Record<string, Node>,
  system: ts.System,
  byFile?: Map<string, References>,
): References {
  const parsed = parsedFilesOf(fileMap);
  const paths: string[] = [];
  const types: string[] = [];
  const imports: string[] = [];
  const relativeImports: string[] = [];

  for (const file of Object.values(fileMap)) {
    const hash = parsed?.get(file.id)?.contentHash;
    const key = hash ? `${file.absPath}\0${hash}` : undefined;
    let selected = key ? references.get(key) : undefined;

    if (!selected) {
      const source = system.readFile(file.absPath);

      if (source === undefined) continue;

      const metadata = ts.preProcessFile(
        source,
        true,
        true,
      );

      selected = {
        paths: metadata.referencedFiles.map((reference) =>
          path.resolve(path.dirname(file.absPath), reference.fileName),
        ),
        types: metadata.typeReferenceDirectives.map(
          (reference) => reference.fileName,
        ),
        imports: metadata.importedFiles.map((reference) => reference.fileName),
        relativeImports: metadata.importedFiles
          .filter(
            (reference) =>
              reference.fileName.startsWith(".") ||
              path.isAbsolute(reference.fileName),
          )
          .map((reference) =>
            path.resolve(path.dirname(file.absPath), reference.fileName),
          ),
      };

      if (key) {
        references.set(key, selected);

        while (references.size > MAX_REFERENCE_ENTRIES) {
          const oldest = references.keys().next().value;

          if (oldest === undefined) break;

          references.delete(oldest);
        }
      }
    }

    byFile?.set(file.absPath, selected);
    paths.push(...selected.paths);
    types.push(...selected.types);
    imports.push(...selected.imports);
    relativeImports.push(...selected.relativeImports);
  }

  return { paths, types, imports, relativeImports };
}
