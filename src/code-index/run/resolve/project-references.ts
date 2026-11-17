/** Директивы TS дополняют import-граф, не исключая ambient и global зависимости. */
import ts from "typescript";
import type { Node } from "../../file-graph/types.ts";
import type { ParsedFile } from "../../lang/parsed-file.ts";
import {
  sourceReferences,
  type SourceReferences,
} from "../../ts-runtime/source-references.ts";

export type References = SourceReferences;

const MAX_REFERENCE_ENTRIES = 10_000;
const references = new Map<string, References>();

export function projectReferences(
  fileMap: Record<string, Node>,
  system: ts.System,
  byFile?: Map<string, References>,
  parsed?: ReadonlyMap<string, ParsedFile>,
): References {
  const paths: string[] = [];
  const types: string[] = [];
  const imports: string[] = [];
  const relativeImports: string[] = [];

  for (const file of Object.values(fileMap)) {
    const syntax = parsed?.get(file.id);
    const hash = syntax?.contentHash;
    const key = hash ? `${file.absPath}\0${hash}` : undefined;

    let selected =
      syntax?.references ?? (key ? references.get(key) : undefined);

    if (!selected) {
      const source = system.readFile(file.absPath);

      if (source === undefined) continue;

      selected = sourceReferences(file.absPath, source);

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
