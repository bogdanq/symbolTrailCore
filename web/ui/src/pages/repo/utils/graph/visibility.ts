import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import { nodeId } from "@/shared/utils/node-id";

export function testNodeIds(files: readonly FileSlice[]): Set<string> {
  const ids = new Set<string>();

  for (const file of files) {
    if (file.tag === "test") {
      ids.add(nodeId(file.repo, file.id));
    }
  }

  return ids;
}

function rowHidden(row: ChainRow, hidden: ReadonlySet<string>): boolean {
  if (hidden.has(nodeId(row.repo, row.file))) {
    return true;
  }

  if (row.originFile === null) {
    return false;
  }

  return hidden.has(nodeId(row.originRepo ?? row.repo, row.originFile));
}

export function filesWithoutTests(
  files: readonly FileSlice[],
  hidden: ReadonlySet<string>,
): FileSlice[] {
  const list: FileSlice[] = [];

  for (const file of files) {
    if (hidden.has(nodeId(file.repo, file.id))) {
      continue;
    }

    list.push(file);
  }

  return list;
}

export function rowsWithoutTests(
  rows: readonly ChainRow[],
  hidden: ReadonlySet<string>,
): ChainRow[] {
  const list: ChainRow[] = [];

  for (const row of rows) {
    if (rowHidden(row, hidden)) {
      continue;
    }

    list.push(row);
  }

  return list;
}
