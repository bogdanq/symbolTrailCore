/** Нормализует адреса исходников, сохраняя все отдельные диапазоны карточки. */
export function sourceRanges(text: string, file: string, pad = ""): string[] {
  const prefix = `${pad}source ${file}`;
  const ranges: string[] = [];
  let grouped = false;

  const append = (range: string) => {
    const match = range.match(/^(\d+)(?:-(\d+))?$/);

    if (match)
      ranges.push(`source ${file}:${match[1]}-${match[2] ?? match[1]}`);
  };

  for (const line of text.split("\n")) {
    if (line === prefix) {
      grouped = true;

      continue;
    }

    if (grouped) {
      if (line.startsWith(`${pad}  `)) append(line.slice(pad.length + 2));

      else grouped = false;
    }

    if (line.startsWith(`${prefix}:`)) append(line.slice(prefix.length + 1));
  }

  return ranges;
}

/** Убирает только структурный отступ перед номером физической строки исходника. */
export function sourceRows(text: string): string[] {
  return text.split("\n").flatMap((line) => {
    const match = line.match(/^ *(\d+  .*?)\r?$/);

    return match ? [match[1]!] : [];
  });
}
