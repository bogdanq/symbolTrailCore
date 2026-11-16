type Opened = {
  column: number;
  span: number;
};

export function openedOnLine(
  text: string,
  name: string,
  nth = 0,
): Opened | undefined {
  if (name === "") {
    return undefined;
  }

  const columns = identColumns(text, name);
  const column = columns[nth];

  if (column === undefined) {
    return undefined;
  }

  return {
    column,
    span: name.length,
  };
}

function identColumns(text: string, name: string): number[] {
  const expression = new RegExp(
    `(?<![\\w$])${escapeRegExp(name)}(?![\\w$])`,
    "g",
  );

  const columns: number[] = [];

  for (const match of text.matchAll(expression)) {
    if (match.index !== undefined) {
      columns.push(match.index + 1);
    }
  }

  return columns;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
