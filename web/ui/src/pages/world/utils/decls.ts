import { nodeId, splitNodeId } from "@/shared/utils/node-id";

const FILE_MARK = ":";

export function declNodeId(repo: string, file: string, symbol: string): string {
  const filePart = encodeURIComponent(file);
  const symbolPart = encodeURIComponent(symbol);

  return nodeId(repo, `${filePart}${FILE_MARK}${symbolPart}`);
}

export function splitDeclNode(
  id: string,
): { repo: string; file: string; symbol: string } | null {
  const parts = splitNodeId(id);

  if (parts === null) {
    return null;
  }

  const mark = parts.rest.indexOf(FILE_MARK);

  if (mark <= 0) {
    return null;
  }

  const file = decodePart(parts.rest.slice(0, mark));
  const symbol = decodePart(parts.rest.slice(mark + FILE_MARK.length));

  if (file === null || symbol === null || file === "" || symbol === "") {
    return null;
  }

  return { repo: parts.repo, file, symbol };
}

function decodePart(value: string): string | null {
  try {
    return decodeURIComponent(value);
  }

  catch {
    return null;
  }
}
