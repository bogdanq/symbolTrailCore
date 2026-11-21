export function nodeId(repo: string, rest: string): string {
  return `${repo}:${rest}`;
}

export function splitNodeId(id: string): { repo: string; rest: string } | null {
  const index = id.indexOf(":");

  if (index <= 0) {
    return null;
  }

  const repo = id.slice(0, index);
  const rest = id.slice(index + 1);

  if (rest === "") {
    return null;
  }

  return { repo, rest };
}
