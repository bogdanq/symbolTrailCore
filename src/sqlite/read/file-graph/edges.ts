import type { InEdge, OutEdge } from "../../../code-index/file-graph";
import { decodeImportRange } from "../../storage-codec";
import type { EdgeRow, SpecifierRow } from "./rows";

function edgeMetadata(row: EdgeRow, specs: SpecifierRow[]) {
  const nameLine: Record<string, number> = {};

  for (const spec of specs) {
    if (spec.line != null) nameLine[spec.name] = spec.line;
  }

  return {
    kind: row.kind,
    specifiers: specs.map((spec) => spec.name),
    ...(row.line != null ? { line: row.line } : {}),
    ...(Object.keys(nameLine).length > 0 ? { nameLine } : {}),
    ...(row.side_effect === 1 ? { sideEffect: true as const } : {}),
    ...(row.import_range != null
      ? {
          importRange: decodeImportRange(
            row.import_range,
            `${row.repo}/${row.from_file}`,
          ),
        }
      : {}),
  };
}

export function outgoingEdge(row: EdgeRow, specs: SpecifierRow[]): OutEdge {
  return {
    to: row.to_file,
    ...edgeMetadata(row, specs),
    ...(row.to_repo != null ? { repo: row.to_repo } : {}),
  };
}

export function incomingEdge(
  row: EdgeRow,
  specs: SpecifierRow[],
  repo: string,
): InEdge {
  return {
    from: row.from_file,
    ...edgeMetadata(row, specs),
    ...(row.to_repo === repo ? { repo: row.repo } : {}),
  };
}
