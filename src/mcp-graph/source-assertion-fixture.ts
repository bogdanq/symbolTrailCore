/** Восстанавливает диапазоны по доставленным физическим строкам, без служебных шапок. */
export function sourceRanges(text: string, file: string, _pad = ""): string[] {
  const ranges: string[] = [];
  let selected = false;
  let start: number | undefined;
  let end = 0;

  const flush = () => {
    if (start !== undefined) ranges.push(`source ${file}:${start}-${end}`);

    start = undefined;
  };

  for (const line of text.split("\n")) {
    if (line.startsWith("[SOURCE] ")) {
      flush();
      selected = line === `[SOURCE] ${file}`;

      continue;
    }

    const number = selected ? line.match(/^(\d+) /) : undefined;

    if (!number) {
      flush();
      selected = false;

      continue;
    }

    const current = Number(number[1]);

    if (start !== undefined && current !== end + 1) flush();

    start ??= current;
    end = current;
  }

  flush();

  return ranges;
}

/** Канонические строки для сравнения текста исходников независимо от layout. */
export function sourceRows(text: string): string[] {
  return text.split("\n").flatMap((line) => {
    const match = line.match(/^(\d+) (.*)$/);

    return match ? [`${match[1]}  ${match[2]}`] : [];
  });
}
