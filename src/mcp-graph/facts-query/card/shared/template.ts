/** Блоки шаблона сохраняют порядок, отступы и пустые строки публичной карточки. */
export type CardBlock = string | readonly string[] | undefined;

export type CardTemplate<Input> = {
  render: (input: Input) => readonly CardBlock[];
};

export function cardLines(...blocks: readonly CardBlock[]): string[] {
  const lines: string[] = [];

  for (const block of blocks) {
    if (block === undefined) continue;

    if (typeof block === "string") lines.push(block);

    else {
      for (const line of block) lines.push(line);
    }
  }

  return lines;
}

export function cardText(...blocks: readonly CardBlock[]): string {
  return cardLines(...blocks).join("\n");
}

/** Пустые секции пропускаются; между непустыми сохраняется одна пустая строка. */
export function separatedBlocks(
  ...blocks: readonly (readonly string[])[]
): string[] {
  const lines: string[] = [];

  for (const block of blocks) {
    if (!block.length) continue;

    if (lines.length) lines.push("");

    for (const line of block) lines.push(line);
  }

  return lines;
}

export function renderCardTemplate<Input>(
  template: CardTemplate<Input>,
  input: Input,
): string {
  return cardText(...template.render(input));
}
